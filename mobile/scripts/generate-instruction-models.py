#!/usr/bin/env python3
"""Build compact procedural instruction mannequins as animated glTF binary files."""
import json, math, struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'models'
IVORY = [0.83, 0.78, 0.68, 1]
BLUE = [0.10, 0.40, 0.78, 1]
PALE = [0.22, 0.55, 0.88, 1]
REGION_COLORS = {
    'upper-thoracic': [0.16, 0.53, 0.88, 1],
    'main-thoracic': [0.12, 0.40, 0.78, 1],
    'lumbar': [0.20, 0.62, 0.78, 1],
}

def build(bend, filename):
    blobs=[]; views=[]; accessors=[]; meshes=[]; nodes=[]; materials=[]
    def blob(data, target=None):
        raw=bytes(data); raw += b'\0' * (-len(raw)%4); offset=sum(len(x) for x in blobs); blobs.append(raw)
        v={'buffer':0,'byteOffset':offset,'byteLength':len(data)}
        if target: v['target']=target
        views.append(v); return len(views)-1
    for name,color,metal,rough in [('porcelain',IVORY,.02,.72),('spine blue',BLUE,.08,.4),('highlight blue',PALE,.05,.42)]:
        materials.append({'name':name,'pbrMetallicRoughness':{'baseColorFactor':color,'metallicFactor':metal,'roughnessFactor':rough},'doubleSided':True})
    region_materials={}
    for name,color in REGION_COLORS.items():
        region_materials[name]=len(materials)
        materials.append({'name':name+' marker','pbrMetallicRoughness':{'baseColorFactor':color,'metallicFactor':.04,'roughnessFactor':.38},'doubleSided':True})
    phone_frame=len(materials)
    materials.append({'name':'operator-phone frame','pbrMetallicRoughness':{'baseColorFactor':[.075,.09,.12,1],'metallicFactor':.62,'roughnessFactor':.28},'doubleSided':True})
    phone_screen=len(materials)
    materials.append({'name':'operator-phone screen','pbrMetallicRoughness':{'baseColorFactor':[.015,.055,.09,1],'metallicFactor':.12,'roughnessFactor':.18},'doubleSided':True})
    phone_dot=len(materials)
    materials.append({'name':'operator-phone orientation dot','pbrMetallicRoughness':{'baseColorFactor':[.85,.9,.92,1],'metallicFactor':.18,'roughnessFactor':.32},'doubleSided':True})
    def mesh(name, verts, faces, mat):
        flat=[v for p in verts for v in p]; idx=[i for f in faces for i in f]
        # Area-weighted vertex normals keep the low-poly surfaces smoothly lit.
        normals=[[0.0,0.0,0.0] for _ in verts]
        for a,b,c in faces:
            u=[verts[b][k]-verts[a][k] for k in range(3)]; v=[verts[c][k]-verts[a][k] for k in range(3)]
            n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
            for q in (a,b,c):
                for k in range(3): normals[q][k]+=n[k]
        smooth=[]
        for n in normals:
            length=math.sqrt(sum(x*x for x in n)) or 1
            smooth.extend(x/length for x in n)
        vi=blob(struct.pack('<%sf'%len(flat),*flat),34962); ni=blob(struct.pack('<%sf'%len(smooth),*smooth),34962); ii=blob(struct.pack('<%sH'%len(idx),*idx),34963)
        xs=[p[0] for p in verts]; ys=[p[1] for p in verts]; zs=[p[2] for p in verts]
        accessors.extend([{'bufferView':vi,'componentType':5126,'count':len(verts),'type':'VEC3','min':[min(xs),min(ys),min(zs)],'max':[max(xs),max(ys),max(zs)]},{'bufferView':ni,'componentType':5126,'count':len(verts),'type':'VEC3'},{'bufferView':ii,'componentType':5123,'count':len(idx),'type':'SCALAR'}])
        meshes.append({'name':name,'primitives':[{'attributes':{'POSITION':len(accessors)-3,'NORMAL':len(accessors)-2},'indices':len(accessors)-1,'material':mat}]}); return len(meshes)-1
    def ellipsoid(name, center, scale, mat, parent=None, local=False):
        v=[]; f=[]; rings=12; seg=20
        for j in range(rings+1):
            phi=math.pi*j/rings
            for i in range(seg):
                t=2*math.pi*i/seg; v.append((scale[0]*math.sin(phi)*math.cos(t),scale[1]*math.cos(phi),scale[2]*math.sin(phi)*math.sin(t)) if local else (center[0]+scale[0]*math.sin(phi)*math.cos(t),center[1]+scale[1]*math.cos(phi),center[2]+scale[2]*math.sin(phi)*math.sin(t)))
        for j in range(rings):
            for i in range(seg):
                a=j*seg+i;b=j*seg+(i+1)%seg;c=(j+1)*seg+(i+1)%seg;d=(j+1)*seg+i; f.extend([(a,b,d),(b,c,d)])
        mi=mesh(name,v,f,mat); node={'name':name,'mesh':mi}
        if parent is not None: node['translation']=list(center) if local else [0,0,0]
        nodes.append(node); idx=len(nodes)-1
        if parent is not None: nodes[parent].setdefault('children',[]).append(idx)
        return idx
    def box(name, dimensions, mat, parent):
        # Simple original cuboid part; dimensions and placement are in the phone's local frame.
        x,y,z=(v/2 for v in dimensions)
        verts=[(-x,-y,-z),(x,-y,-z),(x,y,-z),(-x,y,-z),(-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)]
        faces=[(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
        mi=mesh(name,verts,faces,mat); nodes.append({'name':name,'mesh':mi})
        nodes[parent].setdefault('children',[]).append(len(nodes)-1)
    def rod(name,a,b,r,mat,parent=None):
        # tapered-looking low-poly cylinder oriented from endpoint a to b
        axis=[b[i]-a[i] for i in range(3)]; length=math.sqrt(sum(x*x for x in axis)); u=[x/length for x in axis]
        ref=[0,0,1] if abs(u[2])<.9 else [0,1,0]; cross=lambda x,y:[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]
        q=cross(u,ref); q=[x/math.sqrt(sum(y*y for y in q)) for x in q]; w=cross(u,q); v=[]; f=[]; n=10
        for end in [0,1]:
            c=[a[i]+axis[i]*end for i in range(3)]
            for k in range(n):
                t=2*math.pi*k/n; v.append(tuple(c[i]+r*(q[i]*math.cos(t)+w[i]*math.sin(t)) for i in range(3)))
        for k in range(n):
            l=(k+1)%n; f.extend([(k,l,n+l),(k,n+l,n+k)])
        mi=mesh(name,v,f,mat); nodes.append({'name':name,'mesh':mi})
        if parent is not None: nodes[parent].setdefault('children',[]).append(len(nodes)-1)
    # Shared base stance; bend is an approximately 75-degree forward hinge about hips.
    hip=.99; angle=-math.radians(bend)
    def upper(y,z): return (0,y-hip,z)
    pivot=len(nodes); nodes.append({'name':'hips','translation':[0,hip,0],'rotation':[math.sin(angle/2),0,0,math.cos(angle/2)]})
    # Feet, straight legs, pelvis
    ellipsoid('feet',(-.115,.075,-.045),(.105,.065,.20),0); ellipsoid('right foot',(.115,.075,-.045),(.105,.065,.20),0)
    for x in [-.115,.115]:
        ellipsoid('lower leg', (x,.36,0),(.075,.31,.082),0); ellipsoid('knee',(x,.68,0),(.08,.095,.085),0); ellipsoid('thigh',(x,.83,0),(.105,.20,.115),0)
    ellipsoid('pelvis',(0,.99,0),(.20,.16,.14),0)
    ellipsoid('abdomen',upper(1.19,0),(.205,.22,.13),0,pivot,True)
    ellipsoid('chest',upper(1.48,0),(.27,.27,.15),0,pivot,True)
    ellipsoid('neck',upper(1.75,0),(.075,.10,.075),0,pivot,True); ellipsoid('head',upper(1.88,0),(.14,.17,.13),0,pivot,True)
    # Shoulder joints follow the trunk while counter-rotation keeps arms vertical.
    arm_roots=[]
    for x in [-.26,.26]:
        arm=len(nodes); arm_roots.append(arm)
        nodes.append({'name':'left shoulder' if x<0 else 'right shoulder',
                      'translation':[x,.54,0],
                      'rotation':[-math.sin(angle/2),0,0,math.cos(angle/2)]})
        nodes[pivot].setdefault('children',[]).append(arm)
        side=-1 if x<0 else 1
        elbow_x=side*(.16 if bend else .28)-x
        wrist_x=side*(.048 if bend else .29)-x
        shoulder=(0,0,0); elbow=(elbow_x,-.34,0); wrist=(wrist_x,-.66,.02)
        rod('upper arm',shoulder,elbow,.064,0,arm)
        ellipsoid('elbow',elbow,(.065,.065,.065),0,arm,True)
        rod('forearm',elbow,wrist,.052,0,arm)
        ellipsoid('hand',(wrist[0],wrist[1]-.065,wrist[2]),(.052,.085,.043),0,arm,True)
    # Three visible blue posterior target zones and spine markers.
    for label,y in [('upper-thoracic',1.55),('main-thoracic',1.34),('lumbar',1.10)]:
        p=upper(y,.151); ellipsoid(label,p,(.075,.038,.018),region_materials[label],pivot,True)
    # Back-facing operator phone: +Z is the screen side and X spans the back.
    # Parenting to hips makes its screen turn upward with the bent torso; consumers
    # can move this node along local Y to select a different measurement region.
    if bend:
        phone=len(nodes); nodes.append({'name':'operator-phone','translation':[0,.35,.19]})
        nodes[pivot].setdefault('children',[]).append(phone)
        box('operator-phone body',(.32,.14,.018),phone_frame,phone)
        box('operator-phone screen',(.296,.116,.002),phone_screen,phone)
        ellipsoid('operator-phone orientation dot',(-.137,0,.0105),(.006,.006,.002),phone_dot,phone,True)
    # Slightly raised central spine bead chain
    for y in [1.55,1.47,1.39,1.31,1.23,1.15,1.07]:
        p=upper(y,.153); ellipsoid('spine marker',p,(.022,.022,.014),2,pivot,True)
    # Semantic region nodes (named explicitly for consumers), parent-independent markers.
    # Coordinated hinge settle. Rest transforms are the exact final frame.
    settle=pivot
    tview=blob(struct.pack('<2f',0,1.8)); accessors.append({'bufferView':tview,'componentType':5126,'count':2,'type':'SCALAR','min':[0],'max':[1.8]}); ti=len(accessors)-1
    starts,ends=(-math.radians(65),-math.radians(75)) if bend else (-math.radians(2),0.0)
    vview=blob(struct.pack('<8f',math.sin(starts/2),0,0,math.cos(starts/2),math.sin(ends/2),0,0,math.cos(ends/2))); accessors.append({'bufferView':vview,'componentType':5126,'count':2,'type':'VEC4'}); vi=len(accessors)-1
    compensation=blob(struct.pack('<8f',-math.sin(starts/2),0,0,math.cos(starts/2),-math.sin(ends/2),0,0,math.cos(ends/2)))
    accessors.append({'bufferView':compensation,'componentType':5126,'count':2,'type':'VEC4'})
    animation_samplers=[{'input':ti,'output':vi,'interpolation':'LINEAR'},
                        {'input':ti,'output':len(accessors)-1,'interpolation':'LINEAR'}]
    animation_channels=[{'sampler':0,'target':{'node':settle,'path':'rotation'}}]
    animation_channels += [{'sampler':1,'target':{'node':arm,'path':'rotation'}} for arm in arm_roots]
    doc={'asset':{'version':'2.0','generator':'SpineTest original procedural mannequin generator'},'scene':0,'scenes':[{'nodes':[i for i,n in enumerate(nodes) if not any(i in p.get('children',[]) for p in nodes)]}],'nodes':nodes,'meshes':meshes,'materials':materials,'buffers':[{'byteLength':sum(map(len,blobs))}],'bufferViews':views,'accessors':accessors,'animations':[{'name':'settle','samplers':animation_samplers,'channels':animation_channels}]}
    js=json.dumps(doc,separators=(',',':')).encode(); js+=b' '*(-len(js)%4); binary=b''.join(blobs); total=12+8+len(js)+8+len(binary)
    glb=struct.pack('<4sII',b'glTF',2,total)+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(binary),b'BIN\x00')+binary
    (ROOT/filename).write_bytes(glb)

def validate(path):
    raw=path.read_bytes(); magic,version,total=struct.unpack_from('<4sII',raw)
    assert magic==b'glTF' and version==2 and total==len(raw)
    json_len,kind=struct.unpack_from('<I4s',raw,12); assert kind==b'JSON'
    doc=json.loads(raw[20:20+json_len]); offset=20+json_len
    bin_len,kind=struct.unpack_from('<I4s',raw,offset); assert kind==b'BIN\0' and offset+8+bin_len==len(raw)
    for a in doc['accessors']:
        assert 0<=a['bufferView']<len(doc['bufferViews'])
        assert a['count']>0
    assert len(raw)<500*1024, f'{path.name} exceeded compact asset budget'
    for mesh in doc['meshes']:
        primitive=mesh['primitives'][0]
        assert 'NORMAL' in primitive['attributes'], f"{mesh['name']} lacks smooth normals"
        assert doc['accessors'][primitive['attributes']['NORMAL']]['count']==doc['accessors'][primitive['attributes']['POSITION']]['count']
    names={node['name'] for node in doc['nodes']}
    assert {'upper-thoracic','main-thoracic','lumbar','hips'} <= names
    hips=next(n for n in doc['nodes'] if n['name']=='hips')
    assert len(hips['children'])>=10, 'upper-body parts are not parented to hips'
    clip=doc['animations'][0]; sampler=clip['samplers'][0]; times=doc['accessors'][sampler['input']]
    assert times['min']==[0] and times['max']==[1.8] and clip['name']=='settle'
    assert len(doc['animations'])==1
    assert len(clip['channels'])==3 and clip['channels'][0]['target']=={'node':doc['nodes'].index(hips),'path':'rotation'}
    values=doc['accessors'][sampler['output']]
    assert values['type']=='VEC4' and values['count']==2
    regions=['upper-thoracic','main-thoracic','lumbar']
    region_nodes={n['name']:n for n in doc['nodes'] if n['name'] in regions}
    region_mats={doc['materials'][m]['name'] for name,n in region_nodes.items()
                 for m in [doc['meshes'][n['mesh']]['primitives'][0]['material']]}
    assert region_mats=={name+' marker' for name in regions}, 'semantic markers need independent materials'
    phone_nodes=[n for n in doc['nodes'] if n['name']=='operator-phone']
    if path.name=='forward-bend-instruction.glb':
        assert len(phone_nodes)==1 and phone_nodes[0].get('translation')==[0,.35,.19]
        assert doc['nodes'].index(phone_nodes[0]) in hips['children'], 'phone must be a hips child'
        children=[doc['nodes'][i] for i in phone_nodes[0]['children']]
        phone_parts={n['name']:n for n in children}
        assert {'operator-phone body','operator-phone screen','operator-phone orientation dot'}<=phone_parts.keys()
        def position_bounds(node):
            primitive=doc['meshes'][node['mesh']]['primitives'][0]
            position=doc['accessors'][primitive['attributes']['POSITION']]
            return position['min'],position['max']
        body_min,body_max=position_bounds(phone_parts['operator-phone body'])
        assert all(abs(a+b)<1e-6 for a,b in zip(body_min,body_max))
        assert [round(body_max[0]-body_min[0],3),round(body_max[1]-body_min[1],3),round(body_max[2]-body_min[2],3)]==[.32,.14,.018]
        screen_primitive=doc['meshes'][phone_parts['operator-phone screen']['mesh']]['primitives'][0]
        assert doc['materials'][screen_primitive['material']]['name']=='operator-phone screen'
    else:
        assert not phone_nodes, 'operator phone belongs only in the forward-bend model'
    print(f'{path.name}: {len(raw)} bytes, GLB2 geometry/normals/hierarchy valid, settle 1.8s')

if __name__=='__main__':
    ROOT.mkdir(parents=True,exist_ok=True)
    for bend,name in [(0,'standing-instruction.glb'),(75,'forward-bend-instruction.glb')]:
        build(bend,name); validate(ROOT/name)
