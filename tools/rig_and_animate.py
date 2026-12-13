"""Rigs and animates the fighter.  Usage: python3 rig_and_animate.py fighter.pkl ../assets/fighter.glb"""
import numpy as np, json, struct, pickle, sys
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix, diags
from scipy.interpolate import PchipInterpolator, CubicSpline
S=1.78/737
def P(px,py,z=0): return np.array([(px-960)*S,(902-py)*S,z])
def mx(p): return np.array([-p[0],p[1],p[2]])
def n_(v): return v/np.linalg.norm(v)
FPS=30
# ---------------- skeleton (built on +X = his left) ----------------
names=[];par=[];pos=[];segs=[]   # segs: bone -> (a,b,radius)
def bone(name,parent,p,end=None,r=.03):
    names.append(name);par.append(names.index(parent) if parent else -1);pos.append(np.array(p,float))
    if end is not None: segs.append((len(names)-1,np.array(p,float),np.array(end,float),r))
bone('Root',None,(0,0,0))
bone('LowerTorso','Root',(0,.975,-.008))
bone('UpperTorso','LowerTorso',(0,1.13,-.004))
bone('Neck','UpperTorso',(0,1.475,-.018),(0,1.555,-.008),.052)
bone('Head','Neck',(0,1.56,-.008),(0,1.69,.0),.085)
for x in (-.06,0,.06):
    segs.append((1,np.array([x,.95,-.01]),np.array([x,1.09,0]),.085))
    segs.append((2,np.array([x,1.17,0]),np.array([x*1.4,1.38,0]),.095))
for x in (-.07,.07):
    segs.append((1,np.array([x,.93,-.07]),np.array([x,1.0,-.06]),.066))
wr0=mx(P(713,408,0));palm0=mx(P(693,419,0));sh0=mx(P(894,307,-.008));el0=mx(P(806,366,-.022))
ax0=n_(palm0-wr0)
fingers=[]
for side,m in (('Left',lambda p:p),('Right',mx)):
    sh,el,wr,palm,ax=m(sh0),m(el0),m(wr0),m(palm0),m(ax0)
    bone(side+'Shoulder','UpperTorso',m(np.array([.035,1.43,-.012])),sh,.05)
    bone(side+'UpperArm',side+'Shoulder',sh,el,.043)
    bone(side+'LowerArm',side+'UpperArm',el,wr,.031)
    bone(side+'Hand',side+'LowerArm',wr,palm+ax*.004,.024)
    for i,(z,ln,nm) in enumerate([(.028,.074,'Index'),(.009,.084,'Middle'),(-.010,.078,'Ring'),(-.028,.062,'Pinky')]):
        b=palm+[0,0,z*.9]; t=b+ax*ln+[0,-.003,z*.18]; mid=b+(t-b)*.5
        bone(side+nm+'1',side+'Hand',b,mid,.010);bone(side+nm+'2',side+nm+'1',mid,t,.009)
    a=wr+ax*.02+[0,-.006,.022]; t=wr+ax*.085+[0,-.020,.056]; mid=(a+t)/2
    bone(side+'Thumb1',side+'Hand',a,mid,.014);bone(side+'Thumb2',side+'Thumb1',mid,t,.010)
    hip=m(np.array([.085,.962,-.008]));kn=m(np.array([.080,.522,.004]));an=m(np.array([.070,.120,-.016]))
    ball=m(np.array([.078,.035,.085]));tip=m(np.array([.080,.022,.150]))
    bone(side+'UpperLeg','LowerTorso',hip,kn,.066)
    bone(side+'LowerLeg',side+'UpperLeg',kn,an,.043)
    bone(side+'Foot',side+'LowerLeg',an,ball,.040)
    bone(side+'Toe',side+'Foot',ball,tip,.028)
pos=np.array(pos);NB=len(names);I={n:i for i,n in enumerate(names)}
# ---------------- skin weights ----------------
def weights(v,f):
    d=np.full((len(v),NB),9.0)
    for b,a,e,r in segs:
        u=e-a;t=np.clip((v-a)@u/(u@u),0,1);dd=np.linalg.norm(v-a-t[:,None]*u,axis=1)-r
        bad=np.zeros(len(v),bool)
        if names[b].startswith('Left'): bad=v[:,0]<-.004
        if names[b].startswith('Right'): bad=v[:,0]>.004
        d[:,b]=np.minimum(d[:,b],np.where(bad,9.0,dd))
    W=np.zeros_like(d);W[np.arange(len(v)),d.argmin(1)]=1
    e=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]);e=np.vstack([e,e[:,::-1]])
    A=coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(len(v),len(v))).tocsr();A.data[:]=1
    A=diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
    # more smoothing around big joints, little on fingers and face
    hand=(np.abs(v[:,0])>.57)&(v[:,1]>.95); head=v[:,1]>1.56
    steps=np.where(hand,3,np.where(head,6,70))
    if len(v)<20000: steps=np.maximum(2,steps//3)
    for it in range(steps.max()):
        N=A@W;W=np.where((steps>it)[:,None],.3*W+.7*N,W)
    return W
def top4(W):
    j=np.argsort(-W,1)[:,:4];w=np.take_along_axis(W,j,1);w/=w.sum(1,keepdims=True)
    j[w<1e-4]=0;w[w<1e-4]=0
    return j.astype(np.uint8),w.astype(np.float32)
# ---------------- pose solver ----------------
def rot(axis,a):
    x,y,z=n_(np.array(axis,float));c,s=np.cos(a),np.sin(a);C=1-c
    return np.array([[c+x*x*C,x*y*C-z*s,x*z*C+y*s],[y*x*C+z*s,c+y*y*C,y*z*C-x*s],[z*x*C-y*s,z*y*C+x*s,c+z*z*C]])
Rx=lambda a:rot((1,0,0),a);Ry=lambda a:rot((0,1,0),a);Rz=lambda a:rot((0,0,1),a)
def frame(d,pole):
    d=n_(d);p=pole-d*(pole@d);p=n_(p);return np.column_stack([d,p,np.cross(d,p)])
def ik(p,t,l1,l2,pole):
    v=t-p;D=np.linalg.norm(v);d=v/D;D=np.clip(D,abs(l1-l2)+.02,(l1+l2)*.999)
    c=(l1*l1+D*D-l2*l2)/(2*l1*D);q=n_(pole-d*(pole@d))
    j=p+d*l1*c+q*l1*np.sqrt(max(0,1-c*c));return j,p+d*D
def solve(q):
    G=[np.eye(3)]*NB;X=[np.zeros(3)]*NB;done=set()
    def place(n,R):
        i=I[n];p=par[i];G[i]=R
        X[i]=X[p]+G[p]@(pos[i]-pos[p]);done.add(i)
    def joint(n): i=I[n];p=par[i];return X[p]+G[p]@(pos[i]-pos[p])
    done.add(0)
    hips=Ry(q['hy'])@Rx(q['hp'])@Rz(q['hr'])
    i=I['LowerTorso'];G[i]=hips;X[i]=pos[i]+q['hips'];done.add(i)
    ch=hips@Ry(q['sy'])@Rx(q['sp']);place('UpperTorso',ch)
    nk=ch@Ry(q['ny']*.4)@Rx(q['np']*.4);place('Neck',nk)
    place('Head',ch@Ry(q['ny'])@Rx(q['np']))
    for s,k,sg in (('Left','L',1),('Right','R',-1)):
        place(s+'Shoulder',ch@Rz(sg*q['shrug'+k]))
        # arm: hand target relative to the shoulder joint, in chest space
        sh=joint(s+'UpperArm');tgt=sh+ch@q['hand'+k];pole=ch@q['elb'+k]
        a,b,c=pos[I[s+'UpperArm']],pos[I[s+'LowerArm']],pos[I[s+'Hand']]
        el,wr=ik(sh,tgt,np.linalg.norm(b-a),np.linalg.norm(c-b),pole)
        rp=np.array([0,0,-1.])
        place(s+'UpperArm',frame(el-sh,pole)@frame(b-a,rp).T)
        fr=rot(wr-el,sg*q['tw'+k])@frame(wr-el,pole)@frame(c-b,rp).T
        place(s+'LowerArm',fr);place(s+'Hand',fr)
        ax=m_ax=n_(ax0*np.array([sg,1,1]));nrm=n_(np.cross(ax,(0,0,1)));nrm=nrm if nrm[1]<0 else -nrm
        curl=n_(np.cross(ax,nrm));cu=q['curl'+k]
        for fn in ('Index','Middle','Ring','Pinky'):
            R1=fr@rot(curl,cu*1.35);place(s+fn+'1',R1);place(s+fn+'2',R1@rot(curl,cu*1.7))
        tdir=n_(pos[I[s+'Thumb2']]-pos[I[s+'Thumb1']]);tax=n_(np.cross(tdir,nrm-ax*.6))
        R1=fr@rot(tax,cu*.55);place(s+'Thumb1',R1);place(s+'Thumb2',R1@rot(tax,cu*.8))
        # leg: ankle target in world space
        hp=joint(s+'UpperLeg');a,b,c=pos[I[s+'UpperLeg']],pos[I[s+'LowerLeg']],pos[I[s+'Foot']]
        an=q['foot'+k];yaw=q['fy'+k];pole=Ry(yaw)@q['knee'+k]
        kn,an=ik(hp,an,np.linalg.norm(b-a),np.linalg.norm(c-b),pole)
        rp=np.array([0,0,1.])
        place(s+'UpperLeg',frame(kn-hp,pole)@frame(b-a,rp).T)
        place(s+'LowerLeg',frame(an-kn,pole)@frame(c-b,rp).T)
        fr=Ry(yaw)@Rx(q['fp'+k]);place(s+'Foot',fr);place(s+'Toe',fr@Rx(q['toe'+k]))
    L=[G[i] if par[i]<0 else G[par[i]].T@G[i] for i in range(NB)]
    return L,pos[I['LowerTorso']]+q['hips']
# ---------------- poses ----------------
def V(*a): return np.array(a,float)
AY,AZ=.120,-.016
def base():
    q=dict(hips=V(0,-.008,0),hy=0,hp=0,hr=0,sy=0,sp=.02,ny=0,np=0)
    for k,s in (('L',1),('R',-1)):
        q.update({'shrug'+k:-.04*1,'hand'+k:V(s*.09,-.485,.02),'elb'+k:V(s*.35,0,-1),'tw'+k:0,'curl'+k:.18,
                  'foot'+k:V(s*.085,AY,AZ),'fy'+k:s*.08,'fp'+k:0,'toe'+k:0,'knee'+k:V(0,0,1)})
    return q
def pose(**kw):
    q=base()
    for k,v in kw.items():
        q[k]=np.array(v,float) if isinstance(v,(tuple,list)) else v
    return q
# foot pitched about the ball so that heel can lift while toes stay down
def tiptoe(x,z,a):
    off=V(0,AY-.035,AZ-.085)
    return V(x,.035,.085+z)+Rx(a)@off
def idle(t):
    b=np.sin(2*np.pi*t/3)
    q=pose(hips=(.006*np.sin(2*np.pi*t/6),-.012+.004*b,0),sp=.025+.018*b,np=-.012*b)
    for k,s in (('L',1),('R',-1)): q['hand'+k]=V(s*(.095+.006*b),-.485,.025);q['shrug'+k]=-.04+.025*b
    return q
WALK=1.1
def walk(t):
    u=(t/WALK)%1; tau=2*np.pi*u
    st=.28; duty=.58
    q=pose()
    for k,s,off in (('L',1,0),('R',-1,.5)):
        w=(u+off)%1
        if w<duty:
            f=w/duty; z=st-2*st*f
            pit=-.34*max(0,1-f/.18)                 # heel strike
            push=max(0,(f-.62)/.38)**1.4*.95         # heel peels off
            if push>0: foot=tiptoe(s*.072,z,push); pit=push; toe=-push
            else:
                foot=V(s*.072,AY+.045*max(0,1-f/.18),z+AZ); toe=0
        else:
            f=(w-duty)/(1-duty); e=f*f*(3-2*f)
            a=tiptoe(s*.072,-st,.95); b=V(s*.072,AY+.045,st+AZ)
            foot=a+(b-a)*e; foot[1]+=.095*np.sin(np.pi*f)**1.0*(1-.35*f)
            pit=np.interp(f,[0,.3,.7,1],[.95,.65,-.1,-.34]); toe=-.95*max(0,1-f*3)
        q['foot'+k]=foot;q['fp'+k]=pit;q['toe'+k]=toe;q['fy'+k]=s*.04
        sw=np.cos(2*np.pi*((u+off+.5)%1))      # arm opposes same-side leg
        q['hand'+k]=V(s*.085,-.475+.05*max(0,sw)+.02*abs(sw),.03+.21*sw)
        q['curl'+k]=.3
    # contact u=0, down u=.11, passing u=.29, up u=.39
    q['hips']=V(.018*np.sin(tau),-.040-.022*np.cos(2*tau-2*np.pi*.22),0)
    q['hp']=.05;q['hy']=-.11*np.cos(tau);q['sy']=.2*np.cos(tau);q['sp']=.05+.02*np.cos(2*tau)
    q['ny']=-.09*np.cos(tau);q['np']=-.04;q['hr']=.035*np.sin(tau)
    return q
def keyed(keys,t):
    ts=np.array([k[0] for k in keys]);out={}
    for n in keys[0][1]:
        v=np.array([k[1][n] for k in keys],float)
        out[n]=PchipInterpolator(ts,v,axis=0)(t)
    return out
def both(q,**kw):
    for n,v in kw.items():
        for k,s in (('L',1),('R',-1)):
            if n in('hand','elb','foot'): q[n+k]=V(v[0]*s,v[1],v[2])
            elif n=='fy': q[n+k]=v*s
            else: q[n+k]=v
    return q
neutral=base()
antic=both(pose(hips=(0,-.30,-.13),hp=.30,sp=.50,np=-.42),hand=(.12,-.33,-.34),elb=(.5,.3,-1),curl=.45)
stretch=both(pose(hips=(0,.06,.14),hp=.22,sp=.05,np=-.12),hand=(.03,.07,.47),elb=(.6,-.8,-.2),curl=.1,fp=.95,toe=-.25)
for k,s in (('L',1),('R',-1)): stretch['foot'+k]=tiptoe(s*.085,-.02,.95)
air=pose(hips=(0,.25,.04),hp=.12,sp=.14,np=-.14)
both(air,hand=(.03,-.02,.48),elb=(.7,-.7,-.1),curl=.15)
air.update(footL=V(.085,.57,.14),fpL=.25,footR=V(-.085,.41,-.30),fpR=.85)
land=both(pose(hips=(0,-.09,-.06),hp=.26,sp=.30,np=-.3),hand=(.15,-.34,.30),elb=(.6,0,-1),curl=.1)
deep=both(pose(hips=(0,-.50,-.15),hp=.42,sp=.46,np=-.55),hand=(-.02,-.17,.44),elb=(.8,-.6,0),curl=.2)
rec=both(pose(hips=(0,-.07,-.015),hp=.04,sp=.08),hand=(.11,-.47,.07),curl=.2)
JUMP=3.4
jk=[(0,neutral),(.25,neutral),(.72,antic),(.9,antic),(1.08,stretch),(1.34,air),(1.46,air),(1.70,land),(1.98,deep),(2.18,deep),(2.62,rec),(3.0,neutral),(3.4,neutral)]
def jump(t):
    q=keyed(jk,t)
    for k in 'LR':   # feet never sink through the floor
        q['foot'+k]=q['foot'+k].copy();q['foot'+k][1]=max(q['foot'+k][1],AY if q['fp'+k]<.05 else AY)
    return q
def guardpose(t):
    b=np.sin(2*np.pi*t/.8); c=np.sin(2*np.pi*t/1.6)
    q=pose(hips=(.012*c,-.11+.016*b,-.01),hy=-.42,sy=-.12,sp=.16+.012*b,hp=.04,ny=.06,np=.06)
    q.update(footL=V(.12,AY,.17),fyL=-.12,footR=tiptoe(-.13,-.23,.22),fpR=.22,toeR=-.22,fyR=-.6,
      handL=V(-.085+.006*c,.075+.012*b,.27),elbL=V(.35,-1,.1),twL=1.0,curlL=1.0,
      handR=V(.135,.085+.01*b,.175),elbR=V(-.4,-1,.15),twR=1.0,curlR=1.0,shrugL=.16,shrugR=.16)
    return q
DUCK=2.4
dk_low=both(pose(hips=(0,-.44,-.15),hp=.34,sp=.62,np=.05),elb=(.55,-.5,.8),curl=.55,shrug=.25)
dk_low.update(handL=V(-.09,.17,.20),handR=V(.09,.14,.23),twL=.6,twR=.6,footL=V(.14,AY,.08),footR=V(-.14,AY,-.08),fyL=.2,fyR=-.25)
ready=guardpose(0)
def duck(t):
    return keyed([(0,ready),(.2,ready),(.55,dk_low),(1.55,dk_low),(2.0,ready),(2.4,ready)],t)
def apose(t):
    q=base()
    for k,s in (('L',1),('R',-1)):
        sh=pos[I[('Left' if s>0 else 'Right')+'UpperArm']];w=pos[I[('Left' if s>0 else 'Right')+'Hand']]
        q['hand'+k]=w-sh
    return q
# ---------------- fighting moves ----------------
def mod(src,**kw):
    q={k:(v.copy() if isinstance(v,np.ndarray) else v) for k,v in src.items()}
    for k,v in kw.items():
        if not k.startswith(('wL','wR')): q[k]=np.array(v,float) if isinstance(v,(tuple,list)) else v
    ch=Ry(q['hy'])@Rx(q['hp'])@Rz(q['hr'])@Ry(q['sy'])@Rx(q['sp'])
    for s_ in 'LR':   # wL / wR = fist position relative to its shoulder, in world axes
        if 'w'+s_ in kw: q['hand'+s_]=ch.T@V(*kw['w'+s_])
        if 'we'+s_ in kw: q['elb'+s_]=ch.T@V(*kw['we'+s_])
    return q
R0=ready
def clip(keys): return lambda t: keyed(keys,t)
# jab: guard, smear, hit, follow-through, recover
jab_hit=mod(R0,hips=(0,-.12,.06),hy=-.55,sy=-.28,sp=.19,np=.10,ny=.02,wL=(-.09,.0,.49),weL=(.7,-.5,0),twL=1.4,shrugL=.3)
jab=clip([(0,R0),(.22,R0),(.34,jab_hit),(.48,jab_hit),(.66,mod(R0,hips=(0,-.11,.02),wL=(-.07,.03,.30))),(.80,R0),(1.1,R0)])
# cross: load, pull, drive off the back foot
cr_load=mod(R0,hips=(-.02,-.14,-.03),hy=-.52,sy=-.22,sp=.18)
cr_hit=mod(R0,hips=(.02,-.14,.11),hy=.28,sy=.30,sp=.24,np=.10,ny=-.10,hp=.08,wR=(.11,-.02,.485),weR=(-.7,-.5,0),twR=1.4,shrugR=.3,
           fyR=-.12,fpR=.55,toeR=-.55,footR=tiptoe(-.13,-.23,.55),handL=V(-.10,.09,.17))
cross=clip([(0,R0),(.22,R0),(.36,cr_load),(.52,cr_hit),(.70,cr_hit),(.92,mod(R0,hips=(0,-.12,.03),sy=.05,wR=(.09,.02,.24))),(1.12,R0),(1.4,R0)])
# lead hook: coil, then whip the bent arm across at chin height
hk_load=mod(R0,hips=(.04,-.15,.02),hy=-.62,sy=-.35,sp=.20,wL=(.16,-.02,.20),weL=(1,-.2,-.2),twL=.6)
hk_hit=mod(R0,hips=(-.03,-.13,.03),hy=-.05,sy=.22,sp=.16,ny=-.05,wL=(-.20,.04,.31),weL=(.6,.0,.6),twL=.2,shrugL=.3,fyL=-.55)
hk_end=mod(hk_hit,sy=.34,wL=(-.30,.03,.20))
hook=clip([(0,R0),(.22,R0),(.40,hk_load),(.55,hk_hit),(.68,hk_end),(.92,mod(R0,sy=.02)),(1.1,R0),(1.35,R0)])
# rear uppercut: dip, then drive up through the chin line
up_load=mod(R0,hips=(-.05,-.25,.0),hy=-.45,sy=-.2,sp=.34,np=-.12,wR=(.06,-.36,.14),weR=(-.3,-.3,-1),twR=1.6)
up_hit=mod(R0,hips=(.02,-.07,.08),hy=.10,sy=.22,sp=.04,np=.04,wR=(.14,.17,.31),weR=(-.2,-1,.1),twR=1.9,
           shrugR=.35,fpR=.6,toeR=-.6,footR=tiptoe(-.13,-.23,.6),fyR=-.2)
upper=clip([(0,R0),(.22,R0),(.44,up_load),(.60,up_hit),(.76,up_hit),(1.0,mod(R0,wR=(.08,.02,.22))),(1.2,R0),(1.45,R0)])
# rear round kick: load, spring, hit, follow through, recover
k_load=mod(R0,hips=(.07,-.08,.04),hy=-.05,sy=-.05,hr=-.10,footR=(-.34,.48,.02),kneeR=(-.6,.2,.8),fyR=0,fpR=.9,toeR=0,fyL=.5)
k_spring=mod(k_load,hips=(.09,-.04,.08),hy=.55,hr=-.24,footR=(-.34,.82,.20),kneeR=(-.7,.5,.5),fyL=1.0,sy=-.25)
k_hit=mod(k_spring,hips=(.10,-.03,.08),hy=1.05,hr=-.50,sy=-.35,sp=-.05,ny=-.75,footR=(-.02,1.24,.95),kneeR=(-.3,1,0),fpR=1.15,fyL=1.5,
          wR=(-.30,-.30,-.20),wL=(.02,.05,.30))
kick=clip([(0,R0),(.22,R0),(.42,k_load),(.54,k_spring),(.68,k_hit),(.86,k_hit),(1.06,k_spring),(1.24,k_load),(1.46,R0),(1.75,R0)])
# hit reactions
hd1=mod(R0,hips=(-.03,-.10,-.08),hy=-.15,hp=-.12,sy=.25,sp=-.22,np=-.75,ny=-.6,wL=(.10,-.12,.20),wR=(-.14,-.20,.18),curlL=.5,curlR=.5)
hd2=mod(R0,hips=(-.08,-.20,-.17),hy=-.25,hp=.20,hr=.18,sy=.15,sp=.38,np=.25,ny=-.25,footR=(-.24,AY,-.46),fpR=0,toeR=0,
        wL=(.02,-.30,.22),wR=(-.10,-.12,.22),curlL=.4)
headhit=clip([(0,R0),(.25,R0),(.35,hd1),(.75,hd2),(1.05,hd2),(1.65,R0),(1.9,R0)])
bd1=mod(R0,hips=(0,-.20,-.13),hp=.34,sy=0,sp=.62,np=.30,wL=(-.14,-.30,.14),weL=(.8,-.3,-.5),wR=(.14,-.33,.12),weR=(-.8,-.3,-.5),curlL=.5,curlR=.5)
bd2=mod(bd1,hips=(.03,-.30,-.16),sp=.74,hr=.10)
bodyhit=clip([(0,R0),(.25,R0),(.40,bd1),(.75,bd2),(1.15,bd2),(1.75,R0),(2.0,R0)])
lg1=mod(R0,hips=(.13,-.24,-.02),hr=-.20,sp=.30,sy=.1,footL=(.04,AY,.14),kneeL=(-.7,0,.7),wL=(.20,-.30,.12),wR=(-.02,-.02,.25))
lg2=mod(lg1,hips=(.08,-.33,-.06),sp=.48,hp=.2,np=-.25,wL=(.06,-.42,.16))
leghit=clip([(0,R0),(.25,R0),(.38,lg1),(.65,lg2),(.95,lg2),(1.6,R0),(1.85,R0)])
bk1=mod(R0,hips=(0,-.17,-.12),hp=-.02,sy=-.05,sp=.34,np=.22,wL=(-.13,.10,.17),wR=(.12,.11,.12),shrugL=.35,shrugR=.35,weL=(.3,-1,0),weR=(-.3,-1,0))
blockhit=clip([(0,R0),(.25,R0),(.34,bk1),(.55,mod(bk1,hips=(0,-.15,-.09),sp=.26)),(.95,R0),(1.2,R0)])
MOVES=[('Jab',jab,1.1),('Cross',cross,1.4),('Hook',hook,1.35),('Uppercut',upper,1.45),('Round kick',kick,1.75),
       ('Block hit',blockhit,1.2),('Head hit',headhit,1.9),('Body hit',bodyhit,2.0),('Leg hit',leghit,1.85)]
# ---------------- game clips: footwork, slips, fatigue, get-up ----------------
def step(dx,dz,dur=.5):
    def f(t):
        u=(t/dur)%1; q=guardpose(t*.8/dur)
        for k,off in (('L',0.0),('R',.5)):
            w=(u+off)%1; foot=q['foot'+k].copy()
            if w<.5:   e=w/.5; foot[0]+=dx*(e-.5); foot[2]+=dz*(e-.5); foot[1]+=.05*np.sin(np.pi*e)
            else:      e=(w-.5)/.5; foot[0]+=dx*(.5-e); foot[2]+=dz*(.5-e)
            q['foot'+k]=foot
        q['hips']=q['hips']+V(0,.012*np.cos(4*np.pi*u),0)
        return q
    return f
slipL=clip([(0,R0),(.18,mod(R0,hips=(.14,-.20,0),hr=-.18,sp=.34,sy=-.3,np=.1)),(.34,mod(R0,hips=(.14,-.20,0),hr=-.18,sp=.34,sy=-.3,np=.1)),(.6,R0)])
slipR=clip([(0,R0),(.18,mod(R0,hips=(-.14,-.20,0),hr=.18,sp=.34,sy=.2,np=.1)),(.34,mod(R0,hips=(-.14,-.20,0),hr=.18,sp=.34,sy=.2,np=.1)),(.6,R0)])
def tired(t):
    b=np.sin(2*np.pi*t/1.2)
    return mod(R0,hips=(.01*b,-.10+.02*b,0),sp=.40+.05*b,np=.12,ny=0,wL=(.02,-.30,.22),wR=(-.02,-.30,.20),curlL=.6,curlR=.6)
lying=mod(R0,hips=(0,-.86,-.05),hy=0,sy=0,hp=-1.50,sp=0,np=.1,ny=0,wL=(.30,.05,-.20),wR=(-.30,.05,-.20),curlL=.4,curlR=.4,
          footL=(.18,.14,.72),footR=(-.18,.14,.62),fpL=-1.2,fpR=-1.2,toeL=0,toeR=0,kneeL=(0,1,0),kneeR=(0,1,0),fyL=0,fyR=0)
situp=mod(lying,hips=(0,-.80,-.10),hp=-.55,sp=.55,np=.2,wL=(.22,-.35,-.22),wR=(-.22,-.35,-.22),footL=(.16,.12,.50),footR=(-.16,.12,.30))
knees=mod(R0,hips=(0,-.50,-.10),hy=0,sy=0,hp=.45,sp=.40,np=-.2,wL=(.04,-.38,.28),wR=(-.04,-.40,.24),
          footL=(.15,.12,.22),footR=(-.15,.10,-.30),fpR=.9,toeR=-.8,curlL=.5,curlR=.5)
getup=clip([(0,lying),(.55,situp),(1.25,knees),(1.65,knees),(2.4,R0)])
GAME=[('StepF',step(0,.16),.5),('StepB',step(0,-.16),.5),('StepL',step(.15,0),.5),('StepR',step(-.15,0),.5),
      ('SlipL',slipL,.6),('SlipR',slipR,.6),('Tired',tired,2.4),('GetUp',getup,2.4)]
CLIPS=[('Idle',idle,6.0),('Walk',walk,WALK),('Jump',jump,JUMP),('Guard',guardpose,1.6),('Duck',duck,DUCK)]+MOVES+GAME
def quat(R):
    from scipy.spatial.transform import Rotation
    return Rotation.from_matrix(R).as_quat()
def bake():
    out=[]
    for nm,fn,dur in CLIPS:
        n=int(round(dur*FPS))+1;ts=np.linspace(0,dur,n)
        Q=np.zeros((n,NB,4));H=np.zeros((n,3))
        for i,t in enumerate(ts):
            L,H[i]=solve(fn(t));Q[i]=[quat(R) for R in L]
        for i in range(1,n):
            Q[i]*=np.where((Q[i]*Q[i-1]).sum(1)<0,-1,1)[:,None]
        out.append((nm,ts,Q,H))
    return out
# ---------------- shorts cut into the skin itself ----------------
def split(v,n,f,h):
    v=list(v);n=list(n);cache={};out=[]
    y=lambda i:v[i][1]-h
    def cut(a,b):
        k=(min(a,b),max(a,b))
        if k not in cache:
            i,j=k;t=y(i)/(y(i)-y(j));cache[k]=len(v);v.append(v[i]+(v[j]-v[i])*t);n.append(n_(n[i]+(n[j]-n[i])*t))
        return cache[k]
    for tri in f:
        sd=[y(i)>0 for i in tri]
        if all(sd) or not any(sd): out.append(tri);continue
        k=[i for i in range(3) if sd.count(sd[i])==1][0];a,b,c=np.roll(tri,-k)
        ab,ac=cut(a,b),cut(a,c);out+= [[a,ab,ac],[ab,b,c],[ab,c,ac]]
    return np.array(v,np.float32),np.array(n,np.float32),np.array(out)
def dress(parts):
    v,f,c,n=parts['Body']
    lo,mid,top=(902-578)*S,(902-498)*S,(902-484)*S
    colv=c.copy();tree=cKDTree(v)
    for h in (lo,mid,top): v,n,f=split(v,n,f,h)
    c=colv[tree.query(v)[1]];W=weights(v,f)
    cy=v[f][:,:,1].mean(1);narrow=(np.abs(v[f][:,:,0]).max(1)<.25)
    group={'Body':~(narrow&(cy>lo)&(cy<top)),'Shorts':narrow&(cy>lo)&(cy<mid),'Waistband':narrow&(cy>=mid)&(cy<top)}
    off=np.clip(np.minimum(v[:,1]-lo,top-v[:,1])/.012,0,1)*((np.abs(v[:,0])<.25))
    fat=v+n*(.004*off)[:,None]
    out={};rg=np.random.default_rng(5)
    for nm,m in group.items():
        ff=f[m];used=np.unique(ff);remap=np.zeros(len(v),int);remap[used]=np.arange(len(used))
        col=c[used] if nm=='Body' else np.clip(np.array([.21,.21,.205] if nm=='Shorts' else [.05,.05,.055])*(1+.02*rg.standard_normal((len(used),1))),0,1)
        out[nm]=(fat[used],remap[ff],col.astype(np.float32),n[used],W[used])
    return out
# ---------------- GLB ----------------
def merge(items):
    """one primitive = one draw call; returns merged arrays plus the vertex range of each part"""
    V_,N_,C_,W_,F_,ranges=[],[],[],[],[],{};o=0
    for name,(v,f,c,n,W) in items:
        V_.append(v);N_.append(n);C_.append(c);W_.append(W);F_.append(f+o);ranges[name]=[o,len(v)];o+=len(v)
    return [np.vstack(x) for x in (V_,F_,C_,N_,W_)],ranges
def write(parts,path,clips):
    bins=bytearray();views=[];acc=[]
    def add(arr,ctype,typ,target=None,norm=False,mm=False):
        while len(bins)%4: bins.append(0)
        b=arr.tobytes();v=dict(buffer=0,byteOffset=len(bins),byteLength=len(b))
        if target: v['target']=target
        views.append(v);bins.extend(b)
        a=dict(bufferView=len(views)-1,componentType=ctype,count=len(arr),type=typ)
        if mm: a['min']=np.atleast_1d(arr.min(0)).tolist();a['max']=np.atleast_1d(arr.max(0)).tolist()
        if norm: a['normalized']=True
        acc.append(a);return len(acc)-1
    nodes=[]
    for i,nm in enumerate(names):
        nd=dict(name=nm,translation=(pos[i]-(pos[par[i]] if par[i]>=0 else 0)).tolist())
        ch=[j for j in range(NB) if par[j]==i]
        if ch: nd['children']=ch
        nodes.append(nd)
    ibm=np.array([np.array([[1,0,0,0],[0,1,0,0],[0,0,1,0],[*(-p),1]]) for p in pos],np.float32)
    skin=dict(joints=list(range(NB)),skeleton=0,inverseBindMatrices=add(ibm.reshape(NB,16),5126,'MAT4'))
    rough={'Body':.55,'Shorts':.9,'Waistband':.75,'Hair':.95,'EyeWhites':.25,'Irises':.15,'Pupils':.1,'Brows':.9,'Fighter':.6}
    dressed=dress(parts)
    meshes=[];mats=[];roots=[0]
    items=list(dressed.items())+[(k,p) for k,p in parts.items() if k not in('Body','Shorts','Waistband')]
    full=[]
    for name,data in items:
        v,f,c,n=data[:4]
        if len(data)==5: W=data[4]
        else: W=np.zeros((len(v),NB));W[:,I['Head']]=1
        full.append((name,(v,f,c,n,W)))
    (v,f,c,n,W),ranges=merge(full)
    for name in ['Fighter']:
        j,w=top4(W)
        lin=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
        rgba=np.hstack([np.round(lin*65535),np.full((len(v),1),65535)]).astype(np.uint16)
        big=len(v)>65535
        idx=np.array(f,np.uint32 if big else np.uint16).reshape(-1)
        prim=dict(attributes=dict(POSITION=add(v.astype(np.float32),5126,'VEC3',34962,mm=True),NORMAL=add(n.astype(np.float32),5126,'VEC3',34962),
           COLOR_0=add(rgba,5123,'VEC4',34962,norm=True),JOINTS_0=add(j,5121,'VEC4',34962),WEIGHTS_0=add(w,5126,'VEC4',34962)),
           indices=add(idx,5125 if big else 5123,'SCALAR',34963),material=len(mats))
        mats.append(dict(name=name,pbrMetallicRoughness=dict(metallicFactor=0,roughnessFactor=rough[name])))
        meshes.append(dict(name=name,primitives=[prim]));roots.append(len(nodes));nodes.append(dict(name=name,mesh=len(meshes)-1,skin=0))
    anims=[]
    for nm,ts,Q,H in clips:
        sm=[];ch=[]
        t=add(ts.astype(np.float32),5126,'SCALAR',mm=True)
        def track(node,path_,data,typ):
            sm.append(dict(input=t,output=add(data.astype(np.float32),5126,typ),interpolation='LINEAR'))
            ch.append(dict(sampler=len(sm)-1,target=dict(node=node,path=path_)))
        for b in range(1,NB): track(b,'rotation',Q[:,b],'VEC4')
        track(1,'translation',H-pos[0],'VEC3')
        anims.append(dict(name=nm,samplers=sm,channels=ch))
    while len(bins)%4: bins.append(0)
    g=dict(asset=dict(version='2.0',extras=dict(parts=ranges)),scene=0,scenes=[dict(nodes=roots)],nodes=nodes,meshes=meshes,materials=mats,skins=[skin],animations=anims,accessors=acc,bufferViews=views,buffers=[dict(byteLength=len(bins))])
    js=json.dumps(g,separators=(',',':')).encode();js+=b' '*((4-len(js)%4)%4)
    open(path,'wb').write(struct.pack('<III',0x46546C67,2,28+len(js)+len(bins))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(bins),0x004E4942)+bytes(bins))
    print(path,sum(len(p[1]) for p in parts.values()),len(bins))
clips=bake()
write(pickle.load(open(sys.argv[1],'rb')),sys.argv[2],clips)
