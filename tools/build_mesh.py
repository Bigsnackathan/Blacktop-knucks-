"""Sculpts the fighter mesh with signed distance fields.  Usage: python3 build_mesh.py fighter.pkl"""
import sys, numpy as np, json, struct, base64
from skimage import measure
import fast_simplification, trimesh

S=1.78/737
def P(px,py,z=0): return np.array([(px-960)*S,(902-py)*S,z])
H=0.0030
xs=np.arange(-0.80,0.80+H,H,dtype=np.float32); ys=np.arange(-0.03,1.82,H,dtype=np.float32); zs=np.arange(-0.17,0.21,H,dtype=np.float32)
xs=(xs-xs[len(xs)//2]).astype(np.float32)
F=np.full((len(xs),len(ys),len(zs)),1.0,np.float32)

def region(lo,hi):
    sl=[]
    for a,l,h in zip((xs,ys,zs),lo,hi):
        sl.append(slice(np.searchsorted(a,l),np.searchsorted(a,h)))
    return tuple(sl), np.meshgrid(xs[sl[0]],ys[sl[1]],zs[sl[2]],indexing='ij')
def smin(a,b,k):
    if k<=0: return np.minimum(a,b)
    h=np.clip(0.5+0.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def apply(lo,hi,fn,k,mirror,cut=False,F_=None):
    G=F if F_ is None else F_
    sides=[(lo,hi,1)]
    if mirror: sides.append(((-hi[0],lo[1],lo[2]),(-lo[0],hi[1],hi[2]),-1))
    for l,h,s in sides:
        sl,(X,Y,Z)=region(np.array(l)-0.05,np.array(h)+0.05)
        d=fn(X*s,Y,Z).astype(np.float32)
        G[sl]= -smin(-G[sl],d,k) if cut else smin(G[sl],d,k)

def cone(a,b,r1,r2,k=0.015,mirror=True,flat=1.0,**kw):
    a=np.array(a,float); b=np.array(b,float)
    def fn(X,Y,Z):
        p=np.stack([X-a[0],Y-a[1],(Z-a[2])/flat],-1); v=b-a; v=v*np.array([1,1,1/flat])
        t=np.clip(p@v/(v@v),0,1)
        return (np.linalg.norm(p-t[...,None]*v,axis=-1)-(r1+(r2-r1)*t))*min(flat,1)
    r=max(r1,r2)*max(flat,1)
    apply(np.minimum(a,b)-r,np.maximum(a,b)+r,fn,k,mirror,**kw)
def ell(c,r,k=0.015,mirror=False,**kw):
    c=np.array(c,float); r=np.array(r,float)
    def fn(X,Y,Z):
        q=np.stack([X-c[0],Y-c[1],Z-c[2]],-1)
        k0=np.linalg.norm(q/r,axis=-1); k1=np.linalg.norm(q/(r*r),axis=-1)
        return k0*(k0-1)/np.maximum(k1,1e-9)
    apply(c-r,c+r,fn,k,mirror,**kw)

# torso: elliptical cross-sections (image y, half width px, half depth m, z centre)
prof=np.array([[284,30,.052,-.012],[295,62,.072,-.008],[312,76,.094,0],[340,71,.112,.004],[370,65,.108,.004],
 [405,57,.092,0],[432,55,.088,0],[462,58,.092,0],[488,64,.100,-.004],[515,66,.108,-.012],[538,58,.090,-.012],[552,30,.050,-.008]],float)
py=(902-prof[:,0])*S; o=np.argsort(py)
from scipy.ndimage import gaussian_filter1d
fy=np.linspace(py.min(),py.max(),600)
cur=[gaussian_filter1d(np.interp(fy,py[o],v),16,mode='nearest') for v in (prof[o,1]*S,prof[o,2],prof[o,3])]
def torso(X,Y,Z):
    a,b,zc=[np.interp(Y,fy,c) for c in cur]
    d=(np.sqrt(np.abs(X/a)**2.3+np.abs((Z-zc)/b)**2.3)**(2/2.3)-1)*np.minimum(a,b)
    return np.maximum(d,np.maximum(Y-py.max(),py.min()-Y))
apply((-.21,py.min(),-.14),(.21,py.max(),.14),torso,0.01,False)

# neck, traps, shoulders
cone(P(960,238,-.008),P(960,292,-.018),.050,.058,.022,False)
cone(P(950,260,-.025),P(898,294,-.015),.030,.034,.035)
ell(P(897,305,-.004),(.056,.055,.060),.032,True)
# pecs, back, glutes
ell(P(929,333,.058),(.082,.055,.048),.028,True)
ell(P(925,345,-.058),(.078,.115,.042),.045,True)
ell(P(933,520,-.068),(.074,.078,.058),.030,True)
# arms
sh=P(894,307,-.008); el=P(806,366,-.022); wr=P(713,408,0)
cone(sh,el,.049,.033,.022); cone((sh+el)/2+[0,.006,.012],el*.35+sh*.65,.040,.036,.025)
cone(el,el*.55+wr*.45,.034,.040,.015); cone(el*.55+wr*.45,wr,.040,.022,.012,flat=.85)
# hands
palm=P(693,419,0); ax=palm-wr; ax/=np.linalg.norm(ax)
cone(wr,palm,.022,.029,.012,flat=.55)
for i,(z,ln) in enumerate([(.028,.074),(.009,.084),(-.010,.078),(-.028,.062)]):
    b=palm+[0,0,z*.9]; t=b+ax*ln+[0,-.003,z*.18]
    cone(b,t,.0112,.0080,.006)
cone(wr+ax*.02+[0,-.006,.022],wr+ax*.085+[0,-.020,.056],.016,.0095,.010)
# legs
hip=P(925,505,-.008); kn=P(927,686,.004); an=P(931,848,-.014)
cone(hip,kn,.083,.047,.018); cone(hip*.62+kn*.38+[0,0,.012],kn+[.004,.07,.008],.066,.046,.030)
cone(kn,kn*.68+an*.32+[-.006,0,-.018],.048,.054,.020); cone(kn*.68+an*.32+[-.006,0,-.018],an,.054,.027,.022)
ell(kn+[0,0,.028],(.032,.040,.022),.020,True)
# feet
heel=P(931,866,-.040); ball=P(928,884,.085)
cone(an,heel,.029,.035,.018); cone(an+[0,-.02,.01],ball+[0,.006,0],.031,.028,.025)
cone(heel+[0,-.008,0],ball,.030,.026,.020); ell((ball[0],.026,.078),(.046,.024,.048),.018,True)
for i,(dx,r,ln) in enumerate([(.029,.0150,.052),(.009,.0108,.048),(-.008,.0100,.042),(-.024,.0095,.035),(-.038,.0090,.027)]):
    b=np.array([ball[0]+dx,.017,.10]); cone(b,b+[dx*.12,-.005,ln],r,r*.9,.004)
# chest and belly detail
cone(P(960,305,.128),P(960,362,.135),.006,.008,.014,False,cut=True)
ell(P(960,453,.098),(.008,.010,.016),.008,cut=True)
cone(P(960,378,.130),P(960,435,.108),.005,.005,.018,False,cut=True)
# head
def Q(y,z): return P(960,y,z)
ell(Q(199,-.010),(.074,.082,.088),.012)
ell(Q(220,.010),(.069,.082,.074),.022)
ell(Q(240,.030),(.050,.040,.050),.022)          # jaw
ell(Q(250,.060),(.026,.019,.022),.016)          # chin
ell(P(944,222,.045),(.028,.026,.030),.020,True)  # cheekbones
cone(P(938,198,.068),P(958,197,.078),.008,.008,.018)  # brow
ell(P(947,206.5,.094),(.019,.013,.022),.012,True,cut=True)  # sockets
cone(Q(202,.080),Q(221,.102),.0065,.0105,.009,False)  # nose
ell(P(953,222.5,.089),(.0095,.0085,.011),.006,True)
ell(Q(233.5,.079),(.022,.0052,.012),.004)
ell(Q(239.5,.077),(.019,.0062,.012),.004)
cone(P(945,236.6,.088),P(960,236.4,.093),.0018,.0018,.0025,cut=True)
ell(P(925.5,212,-.012),(.010,.031,.020),.008,True)   # ears
ell(P(922.5,212,-.004),(.006,.017,.010),.004,True,cut=True)

def mesh(G,target):
    v,f,_,_=measure.marching_cubes(G,0.0,spacing=(H,H,H))
    v=(v+[xs[0],ys[0],zs[0]]).astype(np.float32)
    m=trimesh.Trimesh(v,f,process=True)
    m=max(m.split(only_watertight=False),key=lambda c:len(c.faces)) if target>8000 else m
    trimesh.smoothing.filter_taubin(m,iterations=10)
    v,f=m.vertices.astype(np.float32),m.faces
    if len(f)>target:
        v,f=fast_simplification.simplify(v,f,target_count=target)
    m=trimesh.Trimesh(v,f,process=True)
    if m.volume<0: m.invert()
    return m

def clip(off,lo,hi,extra=None):
    X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij')
    d=np.maximum(F-off,np.maximum(lo(X)-Y,Y-hi(Z)))
    return d.astype(np.float32)
# shorts + waistband
top=lambda Z:(902-486)*S+0.008*np.clip(-Z/0.1,-1,1)
shorts=clip(.0055,lambda X:(902-578)*S,top)
band=clip(.0080,lambda X:(902-496)*S+0*X,lambda Z:top(Z)+0.004)
# hair: buzz cut over crown, sides and nape
X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij')
line=np.interp(Z,[-.11,-.07,-.03,.0,.03,.055,.075,.11],[(902-y)*S for y in [240,232,213,197,192,185,183,183]]).astype(np.float32)
ear=((np.abs(X)-.085)/.024)**2+((Y-(902-212)*S)/.040)**2+((Z+.010)/.028)**2
hair=np.maximum.reduce([F-.0022,line-Y,(1-np.sqrt(ear))*.02,np.abs(X)-.12]).astype(np.float32)
del X,Y,Z,ear,line

rng=np.random.default_rng(3)
def col(h): return np.array([int(h[i:i+2],16) for i in (0,2,4)],float)/255
def blob(v,c,r): return np.exp(-np.sum(((v-c)/r)**2,axis=1))[:,None]
parts={}
body=mesh(F,8000)
v=np.array(body.vertices); w=v.copy(); w[:,0]=np.abs(w[:,0])
c=np.tile(col('c99074'),(len(v),1))
def tint(c,pt,r,hx,a): 
    t=np.clip(blob(w,np.array([abs(pt[0]),pt[1],pt[2]]),np.array(r))*a,0,1); return c*(1-t)+col(hx)*t
c=tint(c,Q(218,.06),(.09,.10,.08),'b97c64',.5)      # face warmer
c=tint(c,Q(247,.055),(.055,.032,.055),'8b6655',.75)  # stubble
c=tint(c,Q(231,.085),(.022,.006,.02),'8b6655',.6)
c=tint(c,Q(237,.086),(.020,.0075,.018),'a65f56',.95) # lips
c=tint(c,P(929,348,.108),(.010,.008,.02),'a86a58',.8) # chest
c=tint(c,P(927,685,.05),(.04,.035,.04),'b87560',.6)   # knees
c=tint(c,wr+ax*.11,(.09,.08,.09),'bd7c66',.45)        # hands
c=tint(c,P(929,890,.11),(.09,.04,.09),'d59a7e',.6)    # feet
c=tint(c,P(960,453,.085),(.007,.009,.02),'7c4f40',.8) # navel
c=c*(1+0.02*np.sin(v@[190,230,170])[:,None]*np.sin(v@[-140,90,210])[:,None])
parts['Body']=(body,c)
def solid(m,hx,noise=0):
    n=1+noise*rng.standard_normal((len(m.vertices),1))
    return (m,np.clip(col(hx)*n,0,1))
parts['Shorts']=solid(mesh(shorts,1600),'363634',.02)
parts['Waistband']=solid(mesh(band,700),'0d0d0e')
parts['Hair']=solid(mesh(hair,1100),'75574a',.12)

def sphere(c,sc,sub=2):
    m=trimesh.creation.icosphere(subdivisions=sub); m.apply_scale(sc); m.apply_translation(c); return m
def join(ms): return trimesh.util.concatenate(ms)
# find eye surface depth inside sockets
def surf(p):
    i=np.searchsorted(xs,p[0]); j=np.searchsorted(ys,p[1]); k=np.nonzero(F[i,j]<0)[0][-1]; return zs[k]
eyes=[];iris=[];pup=[];brows=[]
for s in (1,-1):
    c0=P(960+s*13.5,206); z=surf(c0)
    ez=z-.0065
    eyes.append(sphere([c0[0],c0[1],ez],[.0128,.0098,.0105]))
    iris.append(sphere([c0[0],c0[1],ez+.0098],[.0052,.0052,.0018],2))
    pup.append(sphere([c0[0],c0[1],ez+.0112],[.0025,.0025,.0010],2))
    pts=[P(960+s*a,b) for a,b in [(6,199.2),(11,198.3),(17,198.3),(22,199.8)]]
    for p in pts: p[2]=surf(p)+.0005
    for a,b in zip(pts,pts[1:]):
        brows.append(trimesh.creation.cylinder(radius=.0016,sections=5,segment=[a,b])); brows.append(sphere(b,[.0016]*3,1))
parts['EyeWhites']=solid(join(eyes),'e8e0da')
parts['Irises']=solid(join(iris),'5b4232')
parts['Pupils']=solid(join(pup),'0a0807')
parts['Brows']=solid(join(brows),'4a3428')

import pickle
pickle.dump({k:(np.array(m.vertices,np.float32),np.array(m.faces),np.array(c,np.float32),np.array(m.vertex_normals,np.float32)) for k,(m,c) in parts.items()},open(sys.argv[1],'wb'))
