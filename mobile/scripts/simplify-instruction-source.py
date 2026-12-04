#!/usr/bin/env python3
"""Simplify the bundled CC0 rest mesh while retaining rig and inverse binds.

Requires NumPy for vectorized mesh smoothing and skin-space position mapping.
"""
import argparse
import json
import struct
from pathlib import Path

import numpy as np

def read_glb(path):
    raw=path.read_bytes(); off=12; doc=None; binary=b''
    while off<len(raw):
        n,t=struct.unpack_from('<II',raw,off); off+=8; chunk=raw[off:off+n]; off+=n
        if t==0x4e4f534a: doc=json.loads(chunk)
        elif t==0x004e4942: binary=bytearray(chunk)
    return doc,binary

def put_glb(doc,binary,path):
    doc['buffers'][0]['byteLength']=len(binary)
    js=json.dumps(doc,separators=(',',':')).encode(); js+=b' '*((-len(js))%4)
    binary=bytes(binary); binary+=b'\0'*((-len(binary))%4)
    path.write_bytes(struct.pack('<4sII',b'glTF',2,12+8+len(js)+8+len(binary))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(binary),0x004e4942)+binary)

def get_acc(doc,binary,ai):
    a=doc['accessors'][ai]; v=doc['bufferViews'][a['bufferView']]
    n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
    f={5126:'f',5123:'H',5125:'I',5121:'B'}[a['componentType']]
    stride=v.get('byteStride',n*struct.calcsize(f)); off=v.get('byteOffset',0)+a.get('byteOffset',0)
    return np.array([struct.unpack_from('<'+f*n,binary,off+i*stride) for i in range(a['count'])],dtype=float),off,stride

def set_float_accessor(doc,binary,ai,values):
    a=doc['accessors'][ai]; v=doc['bufferViews'][a['bufferView']]
    n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
    off=v.get('byteOffset',0)+a.get('byteOffset',0)
    for i,row in enumerate(values): struct.pack_into('<'+('f'*n),binary,off+i*n*4,*map(float,row))

def node_matrix(node):
    if 'matrix' in node: return np.array(node['matrix']).reshape(4,4).T
    x,y,z,w=node.get('rotation',[0,0,0,1]); r=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
    m=np.eye(4); m[:3,:3]=r@np.diag(node.get('scale',[1,1,1])); m[:3,3]=node.get('translation',[0,0,0]); return m

def smooth_mesh(points, indices, rounds=5, amount=.20):
    neighbors=[set() for _ in points]
    edge_count={}
    for a,b,c in indices.reshape(-1,3):
        neighbors[a].update((int(b),int(c))); neighbors[b].update((int(a),int(c))); neighbors[c].update((int(a),int(b)))
        for u,v in ((a,b),(b,c),(c,a)):
            e=(min(int(u),int(v)),max(int(u),int(v))); edge_count[e]=edge_count.get(e,0)+1
    boundary=set()
    for (a,b),count in edge_count.items():
        if count==1: boundary.update((a,b))
    boundary=np.array(sorted(boundary),dtype=int)
    p=points.copy()
    # Mild isotropic smoothing removes small muscle grooves without erasing the silhouette.
    for _ in range(rounds):
        avg=np.array([p[list(ns)].mean(axis=0) if ns else p[i] for i,ns in enumerate(neighbors)])
        p=p*(1-amount)+avg*amount
        # Preserve open shell borders exactly so overlaps at joints stay sealed.
        p[boundary]=points[boundary]
    return p

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, required=True, help='source Quaternius GLB')
parser.add_argument('--output', type=Path, required=True, help='simplified rest GLB')
args = parser.parse_args()
SRC, OUT = args.source, args.output
doc,binary=read_glb(SRC)
parents=[None]*len(doc['nodes'])
for i,node in enumerate(doc['nodes']):
    for child in node.get('children',[]): parents[child]=i
world=[None]*len(doc['nodes'])
def get_world(i):
    if world[i] is None: world[i]=node_matrix(doc['nodes'][i]) if parents[i] is None else get_world(parents[i])@node_matrix(doc['nodes'][i])
    return world[i]
for i in range(len(world)): get_world(i)
skin=doc['skins'][0]; joints=skin['joints']; ibm=get_acc(doc,binary,skin['inverseBindMatrices'])[0].reshape((-1,4,4)).transpose(0,2,1)
skin_mats=[world[j]@ibm[k] for k,j in enumerate(joints)]
mesh_index=2; primitive=doc['meshes'][mesh_index]['primitives'][0]
pos,_,_=get_acc(doc,binary,primitive['attributes']['POSITION'])
idx=get_acc(doc,binary,primitive['indices'])[0].astype(int).reshape(-1)
joint_ids=get_acc(doc,binary,primitive['attributes']['JOINTS_0'])[0].astype(int)
weights=get_acc(doc,binary,primitive['attributes']['WEIGHTS_0'])[0]
mesh_node=next(i for i,n in enumerate(doc['nodes']) if n.get('mesh')==mesh_index)
world_points=np.zeros((len(pos),3)); skin_blends=[]
for i in range(len(pos)):
    blend=np.zeros((4,4))
    for k in range(4): blend+=skin_mats[joint_ids[i,k]]*weights[i,k]
    skin_blends.append(blend)
    world_points[i]=(blend@np.r_[pos[i],1])[:3]
smoothed=smooth_mesh(world_points,idx)

# Reduce the rear hip projection and fill the center cleft into one calm pelvis contour.
for i,p in enumerate(smoothed):
    x,y,z=p
    hip=max(0.0,min(1.0,(y-.70)/.12,(1.12-y)/.10))
    if hip and z<-.055:
        lateral=max(0.0,1.0-(abs(x)/.205)**2)
        back=max(0.0,min(1.0,(-z-.045)/.09))
        # Narrow central fill and broad rear flattening, with a feathered boundary.
        cleft=np.exp(-((x/.026)**2))*np.exp(-(((y-.91)/.105)**2))*hip
        smoothed[i,2]+=(-.018*cleft + .034*lateral*back*hip)

# Keep arms softly tapered: reduce the high local curvature of the source anatomy.
# Smooth more strongly on upper and lower arms; leave torso, hands and legs under the base smoothing.
arm_indices=[]
for i,(x,y,z) in enumerate(world_points):
    if y>1.20 and abs(x)>.20 and y<1.60: arm_indices.append(i)
arm_sm=smooth_mesh(world_points,idx,rounds=9,amount=.24)
if arm_indices:
    ids=np.array(arm_indices)
    smoothed[ids]=smoothed[ids]*.28+arm_sm[ids]*.72
# Blend the finger ridges into a compact rounded mitten in the source T-pose.
hand_ids=[]
for i,(x,y,z) in enumerate(world_points):
    if .69<abs(x)<.94 and 1.385<y<1.525: hand_ids.append(i)
hand_sm=smooth_mesh(world_points,idx,rounds=13,amount=.22)
if hand_ids:
    ids=np.array(hand_ids)
    smoothed[ids]=smoothed[ids]*.20+hand_sm[ids]*.80

# Map the target rest-pose positions back to mesh space using the unchanged weighted skin matrices.
newpos=np.array([np.linalg.solve(skin_blends[i],np.r_[smoothed[i],1])[:3] for i in range(len(pos))])
set_float_accessor(doc,binary,primitive['attributes']['POSITION'],newpos)

# Recompute smooth vertex normals over the modified continuous body surface.
normals=np.zeros_like(newpos)
for a,b,c in idx.reshape(-1,3):
    face=np.cross(newpos[b]-newpos[a],newpos[c]-newpos[a])
    normals[a]+=face; normals[b]+=face; normals[c]+=face
normals/=np.maximum(np.linalg.norm(normals,axis=1)[:,None],1e-12)
set_float_accessor(doc,binary,primitive['attributes']['NORMAL'],normals)

# A faceless mannequin has a smooth head silhouette with no separate eye or brow meshes.
for node in doc['nodes']:
    if node.get('name') in ('Eyebrows','Eyes'):
        node.pop('mesh',None); node.pop('skin',None)

OUT.parent.mkdir(parents=True,exist_ok=True)
put_glb(doc,binary,OUT)
print(f'{OUT} ({OUT.stat().st_size} bytes); 65-joint inverse binds left unchanged')
