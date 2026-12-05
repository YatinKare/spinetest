#!/usr/bin/env python3
"""Build posed Quaternius CC0 GLBs while preserving source skin/bind data."""
import argparse
import json
import struct
import copy
import math
from pathlib import Path

import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, required=True, help='simplified rest GLB')
parser.add_argument('--standing-output', type=Path, required=True)
parser.add_argument('--bend-output', type=Path, required=True)
args = parser.parse_args()
SRC = args.source
OUTPUTS = ((args.standing_output, False), (args.bend_output, True))
raw=SRC.read_bytes(); magic,version,total=struct.unpack_from('<4sII',raw,0); assert magic==b'glTF' and version==2
o=12; source_doc=None; source_bin=b''
while o<len(raw):
 n,t=struct.unpack_from('<II',raw,o); o+=8; c=raw[o:o+n]; o+=n
 if t==0x4e4f4e4a: raise ValueError('unexpected')
 if t==0x4e4f534a: source_doc=json.loads(c)
 elif t==0x004e4942: source_bin=c
assert source_doc and source_bin

# Source skinned mesh bounds in the rest pose: Y=-0.009510..1.810077m.
# Normalize the actual character mesh to 2.05m and put its lowest vertex on Y=0.
SOURCE_MIN_Y=-0.00950967
SOURCE_MAX_Y=1.81007671
SCALE=2.05/(SOURCE_MAX_Y-SOURCE_MIN_Y)
GROUND=-SOURCE_MIN_Y*SCALE

def qnorm(q):
 n=math.sqrt(sum(x*x for x in q)); return [x/n for x in q]
def qmul(a,b):
 ax,ay,az,aw=a; bx,by,bz,bw=b
 return [aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx,
         aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz]
def qinv(q): return [-q[0],-q[1],-q[2],q[3]]
def qaxis(axis,deg):
 t=math.radians(deg)/2; s=math.sin(t); return [axis[0]*s,axis[1]*s,axis[2]*s,math.cos(t)]
def qfrom_to(a,b):
 a=qnorm(a); b=qnorm(b); d=max(-1,min(1,sum(x*y for x,y in zip(a,b))))
 if d < -0.999999: return [1,0,0,0]
 c=[a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
 return qnorm([*c,1+d])
def vadd(a,b): return [a[i]+b[i] for i in range(3)]
def vsub(a,b): return [a[i]-b[i] for i in range(3)]
def vscale(a,s): return [x*s for x in a]
def vlen(a): return math.sqrt(sum(x*x for x in a))
def qrot(q,v):
 p=qmul(qmul(q,[v[0],v[1],v[2],0]),qinv(q)); return p[:3]

def pack_glb(d,binary,path):
 d['buffers'][0]['byteLength']=len(binary)
 js=json.dumps(d,separators=(',',':')).encode(); js+=b' '*((-len(js))%4)
 binary=bytes(binary); binary+=b'\0'*((-len(binary))%4)
 path.write_bytes(struct.pack('<4sII',b'glTF',2,12+8+len(js)+8+len(binary))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(binary),0x004e4942)+binary)

def node_index(d,name): return next(i for i,n in enumerate(d['nodes']) if n.get('name')==name)
def mesh_doc():
 d=copy.deepcopy(source_doc)
 # All source body materials get a calm, light neutral finish. No source textures are embedded.
 for m in d['materials']:
  p=m.setdefault('pbrMetallicRoughness',{})
  p['baseColorFactor']=[0.72,0.735,0.75,1.0]; p['metallicFactor']=0.0; p['roughnessFactor']=0.72
  m['name']='Soft neutral gray'
 d['asset']['copyright']='Quaternius — CC0 1.0 Universal'
 # Normalize every source node, including skeleton, geometry, and props, without altering bind matrices.
 arm=node_index(d,'Armature'); wrapper=len(d['nodes'])
 d['nodes'].append({'name':'normalized-character-root','translation':[0,GROUND,0],'scale':[SCALE,SCALE,SCALE],'rotation':[0,1,0,0],'children':[arm]})
 d['scenes'][0]['nodes']=[wrapper]
 return d

def add_helpers(d,with_phone):
 ns=d['nodes']; ix={n.get('name'):i for i,n in enumerate(ns)}
 # Coordinate-frame helper is the pelvis joint origin.
 hips=len(ns); ns.append({'name':'hips','translation':[0,0,0],'extras':{'semantic':'hips','sourceJoint':'pelvis','coordinateFrame':'pelvis-local'}})
 ns[ix['pelvis']].setdefault('children',[]).append(hips)
 phone=None
 if with_phone:
  # Source back faces -Z; the normalized wrapper turns it toward product +Z.
  # Place the case clear of the dorsal surface, with its screen normal facing outward.
  # Refit the dorsal offset for the smoothed body. In the final 75-degree bend,
  # the phone's outward face clears the back by about 7 mm at the center.
  phone=len(ns); ns.append({'name':'operator-phone','translation':[0,0.0736,-0.14995],'rotation':[0,1,0,0],'extras':{'semantic':'phone anchor','dimensions':[0.32,0.14,0.018],'rendered':True,'parent':'spine_03'}})
  ns[ix['spine_03']].setdefault('children',[]).append(phone)
 return phone

def append_phone(d,binary,anchor):
 # Small stylized slab plus inset screen, parented to spine_03 and facing out from the back.
 # Dimensions after the normalized wrapper scale are 0.32 x 0.14 x 0.018m.
 def add_mat(name,color,rough):
  d['materials'].append({'name':name,'pbrMetallicRoughness':{'baseColorFactor':color,'metallicFactor':0.0,'roughnessFactor':rough}}); return len(d['materials'])-1
 case_mat=add_mat('Phone graphite case',[0.22,0.24,0.27,1],0.48)
 screen_mat=add_mat('Phone muted glass screen',[0.28,0.36,0.40,1],0.34)
 def box(cx,cy,cz,sx,sy,sz,mat):
  nonlocal binary
  x0,x1=cx-sx/2,cx+sx/2; y0,y1=cy-sy/2,cy+sy/2; z0,z1=cz-sz/2,cz+sz/2
  # Four vertices per face ensure crisp edges and face normals.
  faces=[([(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)],[0,0,1]),
   ([(x1,y0,z0),(x0,y0,z0),(x0,y1,z0),(x1,y1,z0)],[0,0,-1]),
   ([(x1,y0,z1),(x1,y0,z0),(x1,y1,z0),(x1,y1,z1)],[1,0,0]),
   ([(x0,y0,z0),(x0,y0,z1),(x0,y1,z1),(x0,y1,z0)],[-1,0,0]),
   ([(x0,y1,z1),(x1,y1,z1),(x1,y1,z0),(x0,y1,z0)],[0,1,0]),
   ([(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],[0,-1,0])]
  pos=[]; nor=[]; ind=[]
  for verts,n in faces:
   k=len(pos)//3
   for v in verts: pos.extend(v);nor.extend(n)
   ind.extend([k,k+1,k+2,k,k+2,k+3])
  def accessor(data,ctype,typ,count):
   nonlocal binary
   while len(binary)%4: binary+=b'\0'
   off=len(binary); binary+=data; vi=len(d['bufferViews']);d['bufferViews'].append({'buffer':0,'byteOffset':off,'byteLength':len(data),'target':34962 if ctype==5126 else 34963})
   acc={'bufferView':vi,'componentType':ctype,'count':count,'type':typ}
   if typ=='VEC3' and ctype==5126:
    rows=[struct.unpack_from('<3f',data,j*12) for j in range(count)]
    acc['min']=[min(row[k] for row in rows) for k in range(3)];acc['max']=[max(row[k] for row in rows) for k in range(3)]
   ai=len(d['accessors']);d['accessors'].append(acc);return ai
  pa=accessor(struct.pack('<%sf'%len(pos),*pos),5126,'VEC3',24)
  na=accessor(struct.pack('<%sf'%len(nor),*nor),5126,'VEC3',24)
  ia=accessor(struct.pack('<%sH'%len(ind),*ind),5123,'SCALAR',36)
  prim={'attributes':{'POSITION':pa,'NORMAL':na},'indices':ia,'material':mat}
  mi=len(d['meshes']);d['meshes'].append({'name':'Phone '+('screen' if mat==screen_mat else 'case'),'primitives':[prim]})
  ni=len(d['nodes']);d['nodes'].append({'name':'phone-'+('screen' if mat==screen_mat else 'case'),'mesh':mi});d['nodes'][anchor].setdefault('children',[]).append(ni)
 box(0,0.0,0,0.284,0.124,0.016,case_mat)
 # Inset upper face is visually legible; phone lies lengthwise across back.
 box(0,0.0,0.0084,0.258,0.106,0.0008,screen_mat)
 # Charger is on the person's left (-X in the final world pose). Translucent
 # nested edge shells soften each distinct side color without texture assets.
 for side, rgb, label in [(-1,[0.92,0.48,0.14],'charger'),(1,[0.10,0.64,0.69],'opposite')]:
  for layer in range(4):
   alpha=[0.60,0.22,0.10,0.04][layer]
   mat=add_mat(label+' soft highlight '+str(layer),[*rgb,alpha],0.7)
   d['materials'][mat]['alphaMode']='BLEND'
   box(side*0.133,0,0,0.022+layer*0.008,0.12+layer*0.008,0.020+layer*0.006,mat)
   d['nodes'][-1]['name']=label+'-highlight-'+str(layer)
 port_mat=add_mat('Charging port',[0.025,0.035,0.045,1],0.8)
 box(-0.1425,-0.005,0,0.002,0.030,0.008,port_mat)
 d['nodes'][-1]['name']='charger-port'
 thumb_mat=add_mat('Operator thumbs',[0.70,0.62,0.51,1],0.9)
 for side in [-1,1]:
  box(side*0.045,-0.062,0.010,0.027,0.030,0.026,thumb_mat)
  d['nodes'][-1]['name']='operator-thumb-'+str(side)
 # Broad two-zone surface bands use separate materials for selection.
 for name, y, h in [('thoracic', 0.25, 0.40), ('lumbar', -0.20, 0.22)]:
  mat=add_mat(name+' zone',[0.62,0.66,0.65,1],0.8)
  start=len(d['nodes'])
  box(0,y,-0.05,0.16,h,0.006,mat)
  d['nodes'][start]['name']=name
  d['nodes'][anchor]['children'].remove(start)
  spine=node_index(d,'spine_03')
  d['nodes'][spine].setdefault('children',[]).append(start)
 return binary

def hierarchy(d):
 parents=[None]*len(d['nodes'])
 for pi,n in enumerate(d['nodes']):
  for ci in n.get('children',[]): parents[ci]=pi
 return parents

def phone_anchor_placements(d, rotations):
 # Convert each region's reviewed local phone point into the spine_03 frame.
 # The GLB's normalized root scales source joint-local coordinates uniformly.
 fk=world_fk(d,rotations); parents=hierarchy(d)
 names={n.get('name'):i for i,n in enumerate(d['nodes']) if n.get('name')}
 parent_scale={}
 for i in range(len(d['nodes'])):
  chain=[]; node=i
  while node is not None:
   chain.append(node); node=parents[node]
  scale=[1.0,1.0,1.0]
  for node in reversed(chain):
   local=d['nodes'][node].get('scale',[1,1,1])
   scale=[scale[k]*local[k] for k in range(3)]
  parent_scale[i]=scale
 spine=names['spine_03']; spine_pos,spine_q=fk(spine); spine_scale=parent_scale[spine]
 inverse_spine=qinv(spine_q)
 source={
  'thoracic':('spine_03',[0,0.07360,-0.14995]),
  'lumbar':('spine_01',[0,0.00834,-0.05750]),
 }
 result={}
 for region,(parent_name,point) in source.items():
  parent=names[parent_name]; parent_pos,parent_q=fk(parent)
  world_point=vadd(parent_pos,qrot(parent_q,[point[k]*parent_scale[parent][k] for k in range(3)]))
  local_point=qrot(inverse_spine,vsub(world_point,spine_pos))
  local_point=[local_point[k]/spine_scale[k] for k in range(3)]
  rotation=[0.0,1.0,0.0,0.0]
  if region=='lumbar':
   # Carry the lower spine's dorsal normal into the shared spine_03 frame.
   rotation=qnorm(qmul(qmul(inverse_spine,parent_q),rotation))
  result[region]={'position':local_point,'rotation':rotation}
 return result

def calibrate_phone_clearance(d, binary, placements, target=0.007):
 # CPU skin the final 75-degree pose, then place each screen center 7 mm off
 # the skinned dorsal surface along its outward normal.
 def read_accessor(accessor_index):
  a=d['accessors'][accessor_index]; v=d['bufferViews'][a['bufferView']]
  width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
  fmt={5126:'f',5123:'H',5125:'I',5121:'B'}[a['componentType']]
  size=struct.calcsize(fmt); stride=v.get('byteStride',width*size)
  offset=v.get('byteOffset',0)+a.get('byteOffset',0)
  return np.array([struct.unpack_from('<'+fmt*width,binary,offset+i*stride)
                   for i in range(a['count'])],dtype=float)
 def matrix(node):
  if 'matrix' in node: return np.array(node['matrix'],dtype=float).reshape(4,4).T
  q=node.get('rotation',[0,0,0,1]); x,y,z,w=q
  r=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
              [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
              [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
  m=np.eye(4); m[:3,:3]=r@np.diag(node.get('scale',[1,1,1])); m[:3,3]=node.get('translation',[0,0,0])
  return m
 parents=hierarchy(d); worlds=[None]*len(d['nodes'])
 def world(i):
  if worlds[i] is None:
   worlds[i]=matrix(d['nodes'][i]) if parents[i] is None else world(parents[i])@matrix(d['nodes'][i])
  return worlds[i]
 for i in range(len(worlds)): world(i)
 skin=d['skins'][0]; ibm=read_accessor(skin['inverseBindMatrices']).reshape((-1,4,4)).transpose(0,2,1)
 skin_matrices=[world(joint)@ibm[k] for k,joint in enumerate(skin['joints'])]
 body_primitive=d['meshes'][2]['primitives'][0]
 positions=read_accessor(body_primitive['attributes']['POSITION'])
 joint_ids=read_accessor(body_primitive['attributes']['JOINTS_0']).astype(int)
 weights=read_accessor(body_primitive['attributes']['WEIGHTS_0'])
 triangles=read_accessor(body_primitive['indices']).astype(int).reshape(-1,3)
 skinned=np.zeros((len(positions),3))
 for influence in range(4):
  for joint in np.unique(joint_ids[:,influence]):
   indices=np.where(joint_ids[:,influence]==joint)[0]
   points=np.c_[positions[indices],np.ones(len(indices))]@skin_matrices[joint].T
   skinned[indices]+=points[:,:3]*weights[indices,influence:influence+1]
 triangle_points=skinned[triangles]
 spine_index=next(i for i,n in enumerate(d['nodes']) if n.get('name')=='spine_03')
 spine_world=world(spine_index); spine_rotation=spine_world[:3,:3]/np.linalg.norm(spine_world[:3,:3],axis=0)
 spine_scale=np.linalg.norm(spine_world[:3,:3],axis=0)
 def first_hit(origin,direction):
  a,b,c=triangle_points[:,0],triangle_points[:,1],triangle_points[:,2]
  edge1=b-a; edge2=c-a; h=np.cross(np.broadcast_to(direction,edge2.shape),edge2)
  determinant=(edge1*h).sum(axis=1); valid=np.abs(determinant)>1e-10
  inv=np.zeros_like(determinant); inv[valid]=1/determinant[valid]
  s=origin-a; u=inv*(s*h).sum(axis=1); q=np.cross(s,edge1)
  v=inv*(np.broadcast_to(direction,edge1.shape)*q).sum(axis=1)
  distance=inv*(edge2*q).sum(axis=1)
  hits=valid&(u>=0)&(v>=0)&(u+v<=1)&(distance>0)
  assert hits.any(), 'phone screen normal does not intersect the final skinned body'
  return float(distance[hits].min())
 for placement in placements.values():
  local_rotation=placement['rotation']; x,y,z,w=local_rotation
  rot=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
  phone_world=spine_world[:3,:3]@rot
  screen_normal=phone_world[:,2]/np.linalg.norm(phone_world[:,2])
  # The screen's outward face is centered at z=.0084 with .0008 m thickness.
  origin=(spine_world@np.r_[np.array(placement['position']),1])[:3]+phone_world[:,2]*0.0088
  inward=-screen_normal
  # Begin outside the body so a seed point inside it cannot select the far side.
  distance=first_hit(origin+screen_normal*0.5,inward)
  correction=distance-target-0.5
  local_correction=(spine_rotation.T@(inward*correction))/spine_scale
  placement['position']=[placement['position'][k]+local_correction[k] for k in range(3)]
  placement['clearanceMeters']=first_hit(origin+inward*correction,inward)
  assert abs(placement['clearanceMeters']-target)<1e-5, 'screen-to-back clearance calibration failed'

def world_fk(d, rotations):
 ns=d['nodes']; parents=hierarchy(d); cache={}; scales={}
 def get(i):
  if i in cache:return cache[i]
  n=ns[i]; p=parents[i]
  localq=qnorm(rotations.get(i,n.get('rotation',[0,0,0,1])))
  localp=n.get('translation',[0,0,0])
  localscale=n.get('scale',[1,1,1])
  if p is None: pos=localp; q=localq; scales[i]=localscale
  else:
   pp,pq=get(p); pos=vadd(pp,qrot(pq,[localp[j]*scales[p][j] for j in range(3)])); q=qnorm(qmul(pq,localq))
   scales[i]=[scales[p][j]*localscale[j] for j in range(3)]
  cache[i]=(pos,q); return cache[i]
 return get

def pose(d,bend_deg,arm_mode='bend',settle=0):
 ns=d['nodes']; names={n.get('name'):i for i,n in enumerate(ns) if n.get('name')}
 rotations={}
 # Set all three torso joints to the requested world hinge angle, leaving hips and legs neutral.
 # Quaternion conversion uses the real parent world transform, preserving the source's local basis.
 parents=hierarchy(d); base_fk=world_fk(d,{})
 # Distribute the requested trunk angle over the hip hinge and lumbar/thoracic
 # joints. Compensate at the thighs so the feet stay planted as the pelvis hinges.
 if bend_deg:
  # Set each segment's absolute world orientation. A stronger pelvis hinge and
  # progressively smaller additions through the spine produce the requested
  # hip-to-shoulder line without folding only the upper chest.
  cumulative={'pelvis':bend_deg*(55/75),'spine_01':bend_deg*(66/75),
              'spine_02':bend_deg*(73/75),'spine_03':bend_deg}
 else:
  cumulative={}
 for nm,deg in cumulative.items():
  i=names[nm]; p=parents[i]; fk=world_fk(d,rotations)
  parentq=fk(p)[1] if p is not None else [0,0,0,1]
  baseworld=base_fk(i)[1]
  children=ns[i].get('children',[])
  next_bone={'pelvis':'spine_01','spine_01':'spine_02','spine_02':'spine_03',
             'upperarm_l':'lowerarm_l','upperarm_r':'lowerarm_r'}
  bone_child=names.get(next_bone.get(nm,''))
  if bone_child not in children: bone_child=None
  if bone_child is None:
   bone_axis=[0,1,0]
  else:
   bone_axis=qnorm(ns[bone_child].get('translation',[0,1,0]))
  target_axis=qrot(qaxis([1,0,0],-deg),qrot(baseworld,bone_axis))
  align=qfrom_to(qrot(baseworld,bone_axis),target_axis)
  desired=qnorm(qmul(align,baseworld))
  rotations[i]=qnorm(qmul(qinv(parentq),desired))
 fk=world_fk(d,rotations)
 # Cancel pelvis rotation at the thighs so the feet stay planted and the knees stay straight.
 if bend_deg:
  for nm in ('thigh_l','thigh_r'):
   if nm in names:
    i=names[nm]; p=parents[i]; parentq=fk(p)[1] if p is not None else [0,0,0,1]
    baseworld=base_fk(i)[1]
    desired=baseworld
    rotations[i]=qnorm(qmul(qinv(parentq),desired))
  fk=world_fk(d,rotations)
 # Two-link IK, with source bone lengths retained exactly. Local joint rotations are derived from world directions.
 shoulder_l=fk(names['upperarm_l'])[0]; shoulder_r=fk(names['upperarm_r'])[0]
 shoulder_mid=vscale(vadd(shoulder_l,shoulder_r),0.5)
 for side, sign in [('l',1),('r',-1)]:
  upper=names['upperarm_'+side]; lower=names['lowerarm_'+side]; hand=names['hand_'+side]
  shoulder,spq=fk(upper); ltrans=ns[lower].get('translation',[0,0,0]); htrans=ns[hand].get('translation',[0,0,0])
  L1=vlen(ltrans)*SCALE; L2=vlen(htrans)*SCALE; reach=L1+L2-(0.008 if arm_mode=='standing' else 0.025)
  if arm_mode=='standing':
   outward=(0.085*(1-settle)+0.045*settle)
   arm_sign=-sign
   desired=vadd(shoulder,[arm_sign*outward,-reach*math.sqrt(max(0,1-(outward/reach)**2)),0])
  else:
   # Meet in front of the torso, just wider than the centerline and well below
   # the shoulders. Positive source Z becomes product-front (-Z) after the
   # normalized wrapper's 180-degree turn.
   desired=[-sign*(0.015/SCALE), shoulder_mid[1]-(0.46/SCALE),
            shoulder_mid[2]+(0.015/SCALE)]
   dv=vsub(desired,shoulder); dist=vlen(dv)
   if dist>reach: desired=vadd(shoulder,vscale(dv,reach/dist))
  dv=vsub(desired,shoulder); dist=vlen(dv)
  if dist>L1+L2: desired=vadd(shoulder,vscale(dv,(L1+L2-0.001)/dist)); dv=vsub(desired,shoulder);dist=vlen(dv)
  # Select outward elbow branch, with a modest forward offset for natural bent arms.
  axis=[-sign,0,0]; along=vscale(dv,1/max(dist,1e-8)); proj=vscale(along,sum(axis[j]*along[j] for j in range(3)))
  perp=vsub(axis,proj)
  if vlen(perp)<1e-5: perp=[0,0,1]
  perp=qnorm([*perp,0])[:3]
  # Normalize the perpendicular separately (qnorm's 4D normalizer is also valid for xyz vectors).
  perp=vscale(perp,1/max(vlen(perp),1e-8))
  along=vscale(dv,1/max(dist,1e-8)); alonglen=max(0,min(L1,(dist*dist+L1*L1-L2*L2)/(2*max(dist,1e-8))))
  h=math.sqrt(max(0,L1*L1-alonglen*alonglen))
  elbow=vadd(vadd(shoulder,vscale(along,alonglen)),vscale(perp,h))
  # Correct the original world quaternion by the minimal swing from its actual
  # source bone axis to the solved direction. This retains source twist/roll.
  upper_axis=qnorm(ltrans)
  upper_base=base_fk(upper)[1]
  upper_rest_dir=qrot(upper_base,upper_axis)
  q_upper_world=qnorm(qmul(qfrom_to(upper_rest_dir,vsub(elbow,shoulder)),upper_base))
  parent=parents[upper]; parentq=fk(parent)[1] if parent is not None else [0,0,0,1]
  rotations[upper]=qnorm(qmul(qinv(parentq),q_upper_world))
  fk=world_fk(d,rotations)
  _,lower_parent_q=fk(upper)
  lower_axis=qnorm(htrans)
  lower_base=base_fk(lower)[1]
  lower_rest_dir=qrot(lower_base,lower_axis)
  q_lower_world=qnorm(qmul(qfrom_to(lower_rest_dir,vsub(desired,elbow)),lower_base))
  parent=parents[lower]; parentq=fk(parent)[1] if parent is not None else [0,0,0,1]
  rotations[lower]=qnorm(qmul(qinv(parentq),q_lower_world))
  fk=world_fk(d,rotations)
 return rotations, fk

def build(name,bend=False):
 d=mesh_doc(); phone=add_helpers(d,bend); binary=bytearray(source_bin)
 if bend: binary=append_phone(d,binary,phone)
 # clear any prior source transforms? exact default source local transforms are used as bind/rest basis.
 if bend:
  states=[(38,0.0),(56.5,0.55),(75,1.0)]; clip='Forward bend 38 to 75 degrees'
  poses=[pose(d,b,'bend') for b,_ in states]
 else:
  states=[(0,0.0),(0,0.5),(0,1.0)]; clip='Arm settle to relaxed standing'
  poses=[pose(d,0,'standing',settle=s) for _,s in states]
 # Apply last sample to static node TRS, so opening the GLB matches the animation end pose.
 final=poses[-1][0]
 for i,q in final.items(): d['nodes'][i]['rotation']=q
 if bend:
  placements=phone_anchor_placements(d,final)
  calibrate_phone_clearance(d,binary,placements)
  # Keep the screen vertical in the final pose and lift its center by half the
  # phone height so its long bottom edge rests above the calibrated back point.
  spine=node_index(d,'spine_03')
  spine_q=world_fk(d,final)(spine)[1]
  inverse_spine=qinv(spine_q)
  for placement in placements.values():
   placement['position']=vadd(vadd(placement['position'],qrot(placement['rotation'],[0,0,0.0088])),qrot(inverse_spine,[0,0.062,0]))
   placement['edgeClearanceMeters']=placement.pop('clearanceMeters')
   placement['rotation']=inverse_spine
   placement['hold']='upright-landscape-charger-left'
  d['nodes'][phone]['translation']=placements['thoracic']['position']
  d['nodes'][phone]['rotation']=placements['thoracic']['rotation']
  d.setdefault('extras',{})['phonePlacements']=placements
 # Store animation samples; targets include spine and both two-bone arms.
 anim_targets=sorted(set().union(*(p.keys() for p,_ in poses)))
 def add_accessor(data,typ,count):
  nonlocal binary
  while len(binary)%4: binary.append(0)
  off=len(binary);binary.extend(data);vi=len(d['bufferViews']);d['bufferViews'].append({'buffer':0,'byteOffset':off,'byteLength':len(data)})
  acc={'bufferView':vi,'componentType':5126,'count':count,'type':typ}
  values=struct.unpack('<%sf'%(len(data)//4),data)
  if typ=='SCALAR': acc['min']=[min(values)];acc['max']=[max(values)]
  ai=len(d['accessors']);d['accessors'].append(acc);return ai
 times=[0.0,1.3,2.6]; ti=add_accessor(struct.pack('<3f',*times),'SCALAR',3); samplers=[];channels=[]
 for ni in anim_targets:
  qs=[]
  for r,_ in poses: qs.extend(r.get(ni,d['nodes'][ni].get('rotation',[0,0,0,1])))
  # Ensure quaternion hemisphere continuity for linear interpolation.
  fixed=[]
  for k in range(3):
   q=qs[k*4:(k+1)*4]
   if fixed and sum(fixed[-4+j]*q[j] for j in range(4))<0:q=[-x for x in q]
   fixed.extend(q)
  oi=add_accessor(struct.pack('<12f',*fixed),'VEC4',3);si=len(samplers);samplers.append({'input':ti,'output':oi,'interpolation':'LINEAR'})
  channels.append({'sampler':si,'target':{'node':ni,'path':'rotation'}})
 d['animations']=[{'name':clip,'samplers':samplers,'channels':channels}]
 binary=bytes(binary)
 path=Path(name);pack_glb(d,binary,path)
 return d,path,poses

for path,bend in OUTPUTS:
 d,generated_path,poses=build(path.name,bend)
 generated_path.replace(path)
 print(path.name,path.stat().st_size,'nodes',len(d['nodes']),'animations',len(d['animations'][0]['channels']))
 if bend:
  print('final-pose phone placement data:', json.dumps(d['extras']['phonePlacements'],sort_keys=True))
