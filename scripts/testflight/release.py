#!/usr/bin/env python3
"""Durable, resumable TestFlight release orchestration for GitHub Actions."""
import argparse, base64, hashlib, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.serialization import load_pem_private_key

APP_ID = '6842751805'
BUNDLE_ID = 'org.spinetest'
INTERNAL_GROUP = '9e5e49e7-5bcd-442f-9d90-15a025e0a572'
EXTERNAL_GROUP = '1043b11c-81fa-440d-98ea-8b9f7f656da2'
ASC_API = 'https://api.appstoreconnect.apple.com/v1'
GH = 'https://api.github.com'
KIND = 'spinetest-testflight'
ENVIRONMENT = 'testflight-ledger'

class Failure(RuntimeError): pass

def b64(data): return base64.urlsafe_b64encode(data).rstrip(b'=').decode()

class Http:
    def __init__(self, base, headers, timeout=35, retries=4, refresh_headers=None):
        self.base,self.headers,self.timeout,self.retries,self.refresh_headers=base,headers,timeout,retries,refresh_headers
    def request(self, method, path, payload=None, accepted=(200,)):
        body=json.dumps(payload,separators=(',',':')).encode() if payload is not None else None
        safe_retry=method.upper() in ('GET','HEAD','PUT','PATCH','DELETE')
        for attempt in range(self.retries+1):
            headers={**self.headers,**(self.refresh_headers() if self.refresh_headers else {})}
            req=urllib.request.Request(self.base+path,data=body,method=method,headers={**headers,**({'Content-Type':'application/json'} if body is not None else {})})
            try:
                with urllib.request.urlopen(req,timeout=self.timeout) as res:
                    raw=res.read(); data=json.loads(raw or b'{}')
                    if res.status in accepted:return data
                    code=res.status
            except urllib.error.HTTPError as e:
                code=e.code
                try:data=json.loads(e.read() or b'{}')
                except Exception:data={}
                if code in accepted:return data
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                if safe_retry and attempt<self.retries: time.sleep(min(2**attempt,8)); continue
                raise Failure('Network request failed; outcome may be uncertain for this operation') from e
            if safe_retry and code in (429,500,502,503,504) and attempt<self.retries:
                time.sleep(min(2**attempt,8)); continue
            raise Failure('API request failed (%s): %s' % (code, public_errors(data)))
        raise Failure('API request retries exhausted')

def public_errors(data):
    # Include only stable provider error codes, never messages that may echo inputs.
    errors=data.get('errors',[]) if isinstance(data,dict) else []
    return ', '.join(str(e.get('code') or e.get('status') or 'error') for e in errors[:3]) or 'provider error'

class ASC:
    def __init__(self, env=None):
        env=env or os.environ
        key=load_pem_private_key(env['ASC_PRIVATE_KEY'].replace('\\n','\n').encode(),password=None)
        self.env=env; self.key=key; self.http=Http(ASC_API,{'Accept':'application/json'},refresh_headers=lambda:{'Authorization':'Bearer '+self.jwt()})
    def jwt(self):
        now=int(time.time()); head=b64(json.dumps({'alg':'ES256','kid':self.env['ASC_KEY_ID'],'typ':'JWT'},separators=(',',':')).encode())
        claim=b64(json.dumps({'iss':self.env['ASC_ISSUER_ID'],'iat':now,'exp':now+900,'aud':'appstoreconnect-v1'},separators=(',',':')).encode())
        unsigned=head+'.'+claim; r,s=decode_dss_signature(self.key.sign(unsigned.encode(),ec.ECDSA(hashes.SHA256())))
        return unsigned+'.'+b64(r.to_bytes(32,'big')+s.to_bytes(32,'big'))
    def get(self,path): return self.http.request('GET',path)
    def post(self,path,payload): return self.http.request('POST',path,payload,accepted=(200,201,202,204))
    def patch(self,path,payload): return self.http.request('PATCH',path,payload,accepted=(200,204))

class GitHub:
    def __init__(self, env=None):
        env=env or os.environ; self.repo=env['GITHUB_REPOSITORY']; self.http=Http(GH,{'Authorization':'Bearer '+(env.get('GH_TOKEN') or env['GITHUB_TOKEN']),'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'})
    def get(self,p):return self.http.request('GET','/repos/'+self.repo+p)
    def post(self,p,d):return self.http.request('POST','/repos/'+self.repo+p,d,accepted=(200,201,202))
    def status(self,did,state,description):return self.post('/deployments/'+str(did)+'/statuses',{'state':state,'description':description[:140],'environment_url':'https://appstoreconnect.apple.com/apps/'+APP_ID+'/testflight','auto_inactive':False})

def parse_notes(path):
    note=Path(path).read_text(encoding='utf-8').strip()
    if not note or len(note)>4000: raise Failure('Release notes must contain 1–4000 characters')
    return note

def pages(api,path):
    result=[]; page=1; current=path
    while current:
        data=api.get(current)
        if isinstance(data,list):
            result.extend(data)
            if len(data)<100: break
            page+=1
            sep='&' if '?' in path else '?'; current=path+sep+'page='+str(page)
            continue
        if not isinstance(data,dict): raise Failure('Unexpected paginated API response')
        result.extend(data.get('data',[]))
        nxt=(data.get('links') or {}).get('next')
        if nxt:
            current=nxt[len(api.http.base):] if nxt.startswith(api.http.base) else nxt
        elif len(data.get('data',[]))>=100:
            page+=1; sep='&' if '?' in path else '?'; current=path+sep+'page='+str(page)
        else: current=None
    return result

def deployments(gh,sha):
    # Environment and SHA narrowed by API; ignore all deployments without our marker.
    rows=pages(gh,'/deployments?environment='+urllib.parse.quote(ENVIRONMENT)+'&per_page=100')
    out=[]
    for row in rows:
        payload=row.get('payload') or {}
        if payload.get('kind')==KIND: out.append(row)
    return out

def asc_builds(asc,version):
    path='/builds?filter%5Bapp%5D='+APP_ID+'&limit=200&fields%5Bbuilds%5D=version,processingState,expired,preReleaseVersion&fields%5BpreReleaseVersions%5D=version&include=preReleaseVersion'
    builds=[]; included={}
    while path:
        response=asc.get(path); builds.extend(response.get('data',[]))
        included.update({x.get('id'):x.get('attributes',{}).get('version') for x in response.get('included',[]) if x.get('type')=='preReleaseVersions'})
        path=(response.get('links') or {}).get('next')
        if path and path.startswith(asc.http.base):path=path[len(asc.http.base):]
    return [b for b in builds if included.get(b.get('relationships',{}).get('preReleaseVersion',{}).get('data',{}).get('id'))==version]

def allocation(asc,gh,version,sha,run_id,notes):
    for d in deployments(gh,sha):
        p=d.get('payload') or {}
        if str(p.get('run_id'))==str(run_id):
            if p.get('version')!=version or p.get('sha')!=sha or p.get('notes_sha256')!=hashlib.sha256(notes.encode()).hexdigest(): raise Failure('This run already has a release plan with different SHA or notes')
            return d,p,False
    used=[]
    for b in asc_builds(asc,version):
        try:used.append(int(b.get('attributes',{}).get('version')))
        except (ValueError,TypeError):pass
    reservations=pages(gh,'/deployments?environment='+urllib.parse.quote(ENVIRONMENT)+'&per_page=100')
    for d in reservations:
        p=d.get('payload') or {}
        if p.get('kind')==KIND and p.get('version')==version:
            try:used.append(int(p['build_number']))
            except (ValueError,TypeError):pass
    build=max(used,default=0)+1
    payload={'kind':KIND,'sha':sha,'version':version,'build_number':str(build),'notes':notes,'notes_sha256':hashlib.sha256(notes.encode()).hexdigest(),'run_id':str(run_id)}
    dep=gh.post('/deployments',{'ref':sha,'environment':ENVIRONMENT,'auto_merge':False,'required_contexts':[],'production_environment':False,'transient_environment':False,'payload':payload})
    return dep,payload,True

def set_output(values):
    out=os.environ.get('GITHUB_OUTPUT')
    if out:
        with open(out,'a',encoding='utf-8') as f:
            for k,v in values.items():
                if '\n' in str(v) or '\r' in str(v): raise Failure('Unsafe multiline workflow output')
                f.write(f'{k}={v}\n')

def summary(text):
    path=os.environ.get('GITHUB_STEP_SUMMARY')
    if path:
        with open(path,'a',encoding='utf-8') as f:f.write(text+'\n')

def save_manifest(path,m):
    target=Path(path); target.parent.mkdir(parents=True,exist_ok=True); tmp=target.with_suffix(target.suffix+'.tmp'); tmp.write_text(json.dumps(m,indent=2)+'\n'); tmp.replace(target)

def plan(args,asc,gh):
    sha=args.sha.lower()
    if not re.fullmatch('[0-9a-f]{40}',sha): raise Failure('SHA must be exactly 40 hexadecimal characters')
    version=json.loads(Path('mobile/app.json').read_text())['expo']['version']
    if not isinstance(version,str) or not re.fullmatch(r'\d+\.\d+\.\d+',version): raise Failure('mobile/app.json must contain a valid marketing version')
    notes=parse_notes(args.notes_file)
    dep,p,fresh=allocation(asc,gh,version,sha,args.run_id,notes)
    m={'kind':KIND,'sha':sha,'version':version,'build_number':str(p['build_number']),'notes':p['notes'],'run_id':str(args.run_id),'deployment_id':dep['id']}
    artifact=False
    try:
        data=gh.get('/actions/runs/'+str(args.run_id)+'/artifacts?per_page=100')
        artifact=any(x.get('name')=='testflight-ipa' and not x.get('expired') for x in data.get('artifacts',[]))
    except Failure: pass
    states=pages(gh,'/deployments/'+str(dep['id'])+'/statuses?per_page=100')
    if not fresh and not states:
        raise Failure('Release ledger status history is unavailable; refusing to infer that upload is safe. Inspect App Store Connect and this deployment before continuing.')
    exists=any(str(b.get('attributes',{}).get('version'))==str(p['build_number']) for b in asc_builds(asc,version))
    uploaded=any(s.get('description','').startswith('phase: uploaded') for s in states)
    upload_started=any(s.get('description','').startswith('phase: upload_started') for s in states)
    if upload_started and not exists and not uploaded: raise Failure('Upload outcome is uncertain: upload_started is recorded but no ASC build exists. Do not reupload this plan; inspect App Store Connect first.')
    build_required='false' if artifact or exists or uploaded else 'true'
    upload_required='false' if exists or uploaded or upload_started else 'true'
    save_manifest(args.output,m)
    if fresh: gh.status(dep['id'],'in_progress','phase: planned')
    set_output({'build_number':p['build_number'],'manifest':args.output,'deployment_id':dep['id'],'build_required':build_required,'upload_required':upload_required,'artifact_exists':str(artifact).lower()})

def load_manifest(path):
    m=json.loads(Path(path).read_text())
    if m.get('kind')!=KIND or not re.fullmatch('[0-9a-f]{40}',m.get('sha','')) or not isinstance(m.get('version'),str) or not re.fullmatch(r'\d+\.\d+\.\d+',m.get('version','')) or not str(m.get('build_number','')).isdigit(): raise Failure('Invalid release manifest')
    if not (1<=len(m.get('notes',''))<=4000): raise Failure('Invalid release notes in manifest')
    return m

def phase(args,asc,gh):
    m=load_manifest(args.manifest); phase=args.phase
    desc='phase: '+phase+((' delivery:'+re.sub('[^A-Za-z0-9._-]','',args.delivery_id)) if args.delivery_id else '')
    gh.status(m['deployment_id'],'in_progress',desc)

def begin_upload(asc,gh,m):
    """Atomically as practical, gate a non-idempotent upload against durable state."""
    dep=gh.get('/deployments/'+str(m['deployment_id']))
    p=dep.get('payload') or {}
    if p.get('kind')!=KIND or p.get('sha')!=m['sha'] or p.get('version')!=m['version'] or str(p.get('build_number'))!=str(m['build_number']) or p.get('notes')!=m['notes']:
        raise Failure('Release manifest does not match its durable deployment ledger')
    states=pages(gh,'/deployments/'+str(m['deployment_id'])+'/statuses?per_page=100')
    phases=[s.get('description','') for s in states]
    if any(x.startswith('phase: uploaded') for x in phases):return False
    exists=find_build(asc,m) is not None
    started=any(x.startswith('phase: upload_started') for x in phases)
    if exists:return False
    if started:raise Failure('Upload outcome is uncertain: upload_started is recorded but no ASC build exists. Do not reupload this plan; inspect App Store Connect first.')
    if not any(x.startswith(('phase: planned','phase: building','phase: ipa_ready')) for x in phases):
        raise Failure('Release ledger has no known pre-upload phase; refusing an unsafe upload')
    gh.status(m['deployment_id'],'in_progress','phase: upload_started')
    return True

def find_build(asc,m):
    for b in asc_builds(asc,m['version']):
        a=b.get('attributes',{})
        if str(a.get('version'))==str(m['build_number']) and a.get('expired') is not True:return b
    return None

def distribution(asc,gh,m,wait_seconds=1800):
    deadline=time.monotonic()+max(0,wait_seconds); build=None
    while True:
        build=find_build(asc,m)
        if build:
            state=build.get('attributes',{}).get('processingState')
            if state=='VALID':break
            if state in ('FAILED','INVALID'):
                gh.status(m['deployment_id'],'failure','processing_failed:'+state)
                summary('## TestFlight build processing failed\nBuild '+m['version']+' ('+m['build_number']+') was rejected by App Store Connect ('+state+').')
                return 'processing_failed'
        if time.monotonic()>=deadline: raise Failure('Timed out waiting for the exact ASC build to become VALID')
        time.sleep(min(30,max(1,deadline-time.monotonic())))
    bid=build['id']
    app=asc.get('/builds/'+bid+'/app').get('data',{})
    if app.get('id')!=APP_ID:raise Failure('ASC build app ID does not match SpineTest')
    pre=asc.get('/builds/'+bid+'/preReleaseVersion').get('data',{})
    if pre.get('attributes',{}).get('version')!=m['version']:raise Failure('ASC build marketing version mismatch')
    loc=asc.get('/builds/'+bid+'/betaBuildLocalizations?limit=200&fields%5BbetaBuildLocalizations%5D=locale,whatsNew').get('data',[])
    en=next((x for x in loc if x.get('attributes',{}).get('locale')=='en-US'),None)
    locdata={'data':{'type':'betaBuildLocalizations','attributes':{'locale':'en-US','whatsNew':m['notes']},'relationships':{'build':{'data':{'type':'builds','id':bid}}}}}
    if en:
        if en.get('attributes',{}).get('whatsNew')!=m['notes']:
            asc.patch('/betaBuildLocalizations/'+en['id'],{'data':{'type':'betaBuildLocalizations','id':en['id'],'attributes':{'whatsNew':m['notes']}}})
    else: asc.post('/betaBuildLocalizations',locdata)
    # Internal testers should be ready before external setup/review can fail.
    group=asc.get('/betaGroups/'+INTERNAL_GROUP).get('data',{})
    if group.get('attributes',{}).get('isInternalGroup') is not True:raise Failure('Configured internal beta group has unexpected type')
    linked=asc.get('/betaGroups/'+INTERNAL_GROUP+'/builds?limit=200&fields%5Bbuilds%5D=version').get('data',[])
    if not any(x.get('id')==bid for x in linked):asc.post('/builds/'+bid+'/relationships/betaGroups',{'data':[{'type':'betaGroups','id':INTERNAL_GROUP}]})
    detail=asc.get('/builds/'+bid+'/buildBetaDetail').get('data',{})
    detail_id=detail.get('id'); attrs=detail.get('attributes',{})
    if not detail_id:raise Failure('buildBetaDetail missing; cannot verify internal TestFlight readiness')
    if attrs.get('autoNotifyEnabled') is not True:
        asc.patch('/buildBetaDetails/'+detail_id,{'data':{'type':'buildBetaDetails','id':detail_id,'attributes':{'autoNotifyEnabled':True}}})
        detail=asc.get('/builds/'+bid+'/buildBetaDetail').get('data',{}); attrs=detail.get('attributes',{})
    if attrs.get('autoNotifyEnabled') is not True:raise Failure('ASC autoNotifyEnabled did not persist')
    internal_state=attrs.get('internalState') or attrs.get('internalBuildState')
    if internal_state!='IN_BETA_TESTING':raise Failure('ASC build internal state is not IN_BETA_TESTING: '+str(internal_state or 'unknown'))
    gh.status(m['deployment_id'],'in_progress','phase: internal_ready')
    summary('## TestFlight internal testing ready\nBuild '+m['version']+' ('+m['build_number']+') is VALID, attached to the internal group, and in beta testing.')
    # Then attach the external group; this is idempotent and never hides the internal milestone.
    group=asc.get('/betaGroups/'+EXTERNAL_GROUP).get('data',{})
    if group.get('attributes',{}).get('isInternalGroup') is not False:raise Failure('Configured external beta group has unexpected type')
    linked=asc.get('/betaGroups/'+EXTERNAL_GROUP+'/builds?limit=200&fields%5Bbuilds%5D=version').get('data',[])
    if not any(x.get('id')==bid for x in linked):asc.post('/builds/'+bid+'/relationships/betaGroups',{'data':[{'type':'betaGroups','id':EXTERNAL_GROUP}]})
    current=asc.http.request('GET','/builds/'+bid+'/betaAppReviewSubmission',accepted=(200,404))
    sub=current.get('data')
    review=sub.get('attributes',{}).get('betaReviewState') if sub else None
    if review=='REJECTED':
        summary('## TestFlight external review rejected\nBuild '+m['version']+' ('+m['build_number']+') was rejected by beta review.')
        return 'external_rejected'
    if review=='APPROVED':
        summary('## TestFlight external review approved\nBuild '+m['version']+' ('+m['build_number']+') is approved for external testing.')
        return 'external_approved'
    if review in ('WAITING_FOR_REVIEW','IN_REVIEW'):return 'external_submitted'
    try:
        asc.post('/betaAppReviewSubmissions',{'data':{'type':'betaAppReviewSubmissions','relationships':{'build':{'data':{'type':'builds','id':bid}}}}})
        return 'external_submitted'
    except Failure as e:
        if 'ANOTHER_BUILD_IN_REVIEW' in str(e):
            summary('External TestFlight review deferred because another build is already in review. Internal testing is ready; reconcile will retry.')
            return 'external_deferred'
        raise

def distribute_cmd(args,asc,gh):
    m=load_manifest(args.manifest)
    result=distribution(asc,gh,m,args.wait_seconds)
    if result=='processing_failed':raise Failure('Apple rejected this build during processing; see the release summary')
    if result=='external_deferred': gh.status(m['deployment_id'],'success','external_deferred')
    elif result in ('external_approved','external_rejected'):
        gh.status(m['deployment_id'],'success' if result=='external_approved' else 'failure',result)
        if result=='external_rejected':raise Failure('External beta review rejected this build; internal testing remains available')
    else: gh.status(m['deployment_id'],'success','external_submitted')

def reconcile(args,asc,gh):
    allrows=pages(gh,'/deployments?environment='+urllib.parse.quote(ENVIRONMENT)+'&per_page=100')
    done=0
    for d in allrows:
        p=d.get('payload') or {}
        if p.get('kind')!=KIND:continue
        states=pages(gh,'/deployments/'+str(d['id'])+'/statuses?per_page=100')
        states=sorted(states,key=lambda x:x.get('created_at',''),reverse=True)
        latest=states[0].get('description','') if states else ''
        if latest in ('external_review_terminal','external_approved','external_rejected') or latest.startswith('processing_failed:'):continue
        eligible=latest.startswith(('phase: upload_started','phase: uploaded','phase: internal_ready')) or latest=='external_deferred' or latest=='external_submitted'
        if not eligible:continue
        m={'kind':KIND,'sha':p['sha'],'version':p['version'],'build_number':str(p['build_number']),'notes':p['notes'],'run_id':p['run_id'],'deployment_id':d['id']}
        try: result=distribution(asc,gh,m,0)
        except Failure as e:
            if 'Timed out waiting' in str(e):continue
            raise
        if result=='external_deferred':gh.status(d['id'],'success','external_deferred')
        elif result=='external_approved':gh.status(d['id'],'success','external_approved')
        elif result=='external_rejected':gh.status(d['id'],'failure','external_rejected')
        elif result=='processing_failed':pass
        else:gh.status(d['id'],'success','external_submitted')
        done+=1
        if done>=args.limit:break

def main(argv=None):
    ap=argparse.ArgumentParser();sp=ap.add_subparsers(dest='command',required=True)
    p=sp.add_parser('plan');p.add_argument('--sha',required=True);p.add_argument('--run-id',required=True);p.add_argument('--notes-file',required=True);p.add_argument('--output',required=True)
    p=sp.add_parser('phase');p.add_argument('--manifest',required=True);p.add_argument('--phase',required=True,choices=['building','ipa_ready','upload_started','uploaded']);p.add_argument('--delivery-id')
    p=sp.add_parser('begin-upload');p.add_argument('--manifest',required=True)
    p=sp.add_parser('distribute');p.add_argument('--manifest',required=True);p.add_argument('--wait-seconds',type=int,default=1800)
    p=sp.add_parser('reconcile');p.add_argument('--limit',type=int,default=10)
    args=ap.parse_args(argv)
    try:
        gh=GitHub()
        if args.command=='phase':phase(args,None,gh)
        else:
            asc=ASC()
            if args.command=='plan':plan(args,asc,gh)
            elif args.command=='begin-upload':
                m=load_manifest(args.manifest)
                print(json.dumps({'upload_required':begin_upload(asc,gh,m)}))
            elif args.command=='distribute':distribute_cmd(args,asc,gh)
            else:reconcile(args,asc,gh)
    except (Failure,KeyError,ValueError,OSError,json.JSONDecodeError) as e:
        print('testflight release: '+str(e),file=sys.stderr);return 1
    return 0
if __name__=='__main__':sys.exit(main())
