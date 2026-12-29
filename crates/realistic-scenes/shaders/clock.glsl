uniform vec4 G0,G1;
const float TA=6.2831853;
const vec2 X0=vec2(-.62,-.17),X1=vec2(-.0865,.138),X2=vec2(.1661,-.1854),X3=vec2(.4068,.0314),X4=vec2(.5167,.238),XB=vec2(.60,-.235),XR=vec2(-.52,.335),XC=vec2(-.285,.385);
vec2 rt(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x+s*p.y,-s*p.x+c*p.y);}
float cap2(vec2 p,vec2 a,vec2 b,float r){vec2 u=p-a,v=b-a;return length(u-v*clamp(dot(u,v)/dot(v,v),0.,1.))-r;}
float hol(vec2 p,float rh,float ri,float k,float w){float r=length(p),a=atan(p.y,p.x);float q=(fract(a/TA*k+.5)-.5)*TA/k;float sp=abs(sin(q))*r;return smax(max(r-ri,rh-r),w*(.75+.5*(1.-(r-rh)/(ri-rh))+.0)-sp,.012);}
/* A wheel: outline of the teeth, openings between the arms. */
float gear(vec2 p,float n,float m,float an,float k,float w){float R=n*m*.5,r=length(p);if(r>R+m*2.2)return r-R-m;p=rt(p,an);float a=atan(p.y,p.x),pi=TA*R/n,u=abs(fract(a*n/TA+.5)-.5)*pi;float o=R+m*mix(.95,-1.15,smoothstep(pi*.10,pi*.36,u));float d=(r-o)*.62;if(k>0.)d=smax(d,-hol(p,R*.26,R-m*3.6-.012,k,w),.004);return d;}
float esc(vec2 p,float an){float r=length(p);if(r>.15)return r-.13;p=rt(p,an);float a=atan(p.y,p.x)/TA*15.,f=fract(a);float o=mix(.088,.128,pow(f,1.7))*step(f,.93)+.088*step(.93,f);o=mix(o,.088,smoothstep(.90,.96,f));float d=(r-o)*.5;return smax(d,-hol(p,.03,.074,4.,.007),.004);}
const int N=17;
/* Height of each part, then its outline. Counted from the top. */
float hgt(int i){return i==0?.40:i==1?.375:i==2?.345:i==3?.335:i==4?.33:i==5?.325:i==6?.30:i==7?.285:i==8?.25:i==9?.215:i==10?.20:i==11?.165:i==12?.15:i==13?.105:i==14?.09:i==15?.06:.045;}
float dscrew(vec2 p,int s){float d=9.;if(s==0){d=min(d,length(p-vec2(-.70,.13)));d=min(d,length(p-vec2(-.20,.265)));d=min(d,length(p-vec2(-.715,.44)));d=min(d,length(p-vec2(-.075,.43)));d=min(d,length(p-vec2(.12,.42)));d=min(d,length(p-vec2(.335,.44)));d=min(d,length(p-vec2(.69,.43)));d=min(d,length(p-vec2(.02,-.44)));d=min(d,length(p-vec2(.26,-.455)));d=min(d,length(p-vec2(.745,-.43)));}return d;}
float ax(vec2 p,int k){float d=length(p-X1);d=min(d,length(p-X2));d=min(d,length(p-X3));d=min(d,length(p-X4));d=min(d,length(p-XB));return k==0?d:min(d,length(p-X0));}
float shp(int i,vec2 p){
  if(i==0)return min(dscrew(p,0)-.030,ax(p,0)-.034);
  /* All toothed wheels in one place: center, teeth, size, angle, arms. */
  if(i==1||i==8||i==9||i==10||i==11||i==12||i==13||i==14||i==16){vec2 c=X0;float n=80.,m=.011,a=G0.x,k=0.,w=0.;
    if(i==1){if(length(p-XR)-.158<length(p-XC)-.094){c=XR;n=44.;m=.0072;a=-G1.w;}else{c=XC;n=26.;m=.0072;a=G1.w*44./26.+.05;}}
    else if(i==8){c=X4;n=30.;m=.0052;a=G1.x;}else if(i==9){c=X3;n=60.;m=.0052;a=G0.w;k=5.;w=.011;}else if(i==10){c=X3;n=36.;m=.006;a=G0.w;}
    else if(i==11){c=X2;n=72.;m=.006;a=G0.z;k=5.;w=.014;}else if(i==12){c=X2;n=36.;m=.0076;a=G0.z;}else if(i==13){c=X1;n=72.;m=.0076;a=G0.y;k=6.;w=.015;}else if(i==14){c=X1;n=32.;m=.011;a=G0.y;}
    return gear(p-c,n,m,a,k,w);}
  if(i==2){/* Bridge of the barrel, bridge of the train. */
    float d=max(-p.x-.90,max(p.x+.13+.10*(p.y-.3),.085-p.y));d=smax(d,.335-length(p-X0),.03);d=smax(d,.12-length(p-X1+vec2(-.05,.02)),.02);
    float f=cap2(p,X1,vec2(.05,.30),.047);f=smin(f,cap2(p,vec2(.05,.30),vec2(.16,.62),.085),.07);d=min(d,f);
    f=cap2(p,X2,vec2(.13,-.33),.045);f=smin(f,cap2(p,vec2(.02,-.44),vec2(.27,-.455),.066),.08);f=smin(f,max(-.48-p.y+0.,0.)+max(-.02-p.x,p.x-.32)*.0+max(p.y+.47,max(-.04-p.x,p.x-.33)),.06);d=min(d,f);
    f=cap2(p,X3,vec2(.36,.27),.042);f=smin(f,cap2(p,vec2(.36,.27),vec2(.33,.62),.075),.06);d=min(d,f);
    f=cap2(p,X4,vec2(.62,.36),.044);f=smin(f,cap2(p,vec2(.62,.36),vec2(.74,.60),.10),.07);return min(d,f);}
  if(i==3){/* Cock of the balance. */float f=cap2(p,XB,vec2(.70,-.36),.050);return smin(f,cap2(p,vec2(.70,-.36),vec2(.86,-.52),.105),.08);}
  if(i==4){/* Spring of the balance: it opens and closes. */vec2 q=p-XB;float r=length(q),a=atan(q.y,q.x);float tw=G1.y*(1.-r/.125);float k=r/.0118-(a-tw)/TA;return max(max(abs(fract(k)-.5)*.0118-.0019,r-.122),.03-r);}
  if(i==5){vec2 q=rt(p-XB,G1.y);float r=length(q);float d=abs(r-.196)-.0165;float a=atan(q.y,q.x);float s=abs(sin((fract(a/TA*2.)-.5)*TA/2.))*r;float arm=max(s-.0125-.008*smoothstep(.12,.0,r),r-.19);d=smin(d,arm,.018);float b=(fract(a/TA*14.)-.5)*TA/14.;vec2 z=vec2(r*cos(b)-.2205,r*sin(b));d=min(d,max(abs(z.x)-.010,abs(z.y)-.0075)-.002);return min(d,r-.03);}
  if(i==6)return esc(p-X4,G1.x);
  if(i==7){/* The lever between the escape wheel and the balance. */vec2 q=p-vec2(.565,.075);q=rt(q,.10*sign(sin(G1.x*7.5))*1.);float d=cap2(q,vec2(0),vec2(.018,-.15),.009);d=smin(d,cap2(q,vec2(-.075,.055),vec2(.062,.060),.013),.02);d=smin(d,length(q)-.022,.02);return d;}
  return length(p-X0)-.355;}
vec2 axis(int i){return i==1?(vec2(0)):i==5?XB:i==6||i==8?X4:i==9||i==10?X3:i==11||i==12?X2:i==13||i==14?X1:X0;}
float bev(int i){return i==0?.007:i==1?.006:i==2||i==3?.0085:i==4?.002:i==5?.007:i==15?.012:.0042;}
const vec3 L1=normalize(vec3(-.55,.62,.75));
/* The room the metal mirrors: a long lamp, a warm window, dark walls. */
vec3 room(vec3 r){vec3 c=vec3(.020,.022,.030)+vec3(.10,.10,.12)*smoothstep(-.2,1.,r.y)*.35;float a=dot(r,normalize(vec3(-.45,.55,.70)));c+=mix(CA,vec3(1.),.62)*3.2*smoothstep(.90,.975,a);vec2 q=r.xy/max(r.z,.12);c+=mix(CB,vec3(1),.30)*1.3*smoothstep(.10,.0,abs(q.x-.95+.35*q.y)-.12)*smoothstep(.9,.5,abs(q.y));c+=CA*.55*smoothstep(.35,.0,length(q-vec2(-.1,-1.25))-.35);return c*(1.+.5*BE);}
float per(vec2 p,vec2 c,float e,vec3 n){vec2 d=normalize(p-c+1e-5);vec3 t=normalize(vec3(-d.y,d.x,0.));vec3 h=normalize(L1+vec3(0,0,1));float x=dot(t,h);return pow(max(1.-x*x,0.),e);}
void main(){vec2 s0=board();s0*=1.0+.012*sin(T*.21);s0+=ripple(s0)*.004;vec2 cam=.10*vec2(sin(T*.17),cos(T*.13)*.7)+s0*.055;
  int H=N;vec2 p=s0;float d=0.,px=VW.z/R.y,cov=1.;float z=0.;
  vec3 col;vec3 n=vec3(0,0,1);float sh=1.,ao=1.;
  /* One loop: 0 which part is seen, 1 slope of its edge, 2 shadow of the parts above, 3 closeness of their edges. */
  int st=0,i=0;vec2 g=vec2(0);
  for(int u=Z;u<60;u++){vec2 q;float zj=hgt(i),dz=zj-z;int w=i;
    if(st==0)q=s0-cam*zj;else if(st==1){q=p+(i<2?vec2(i==0?.0009:-.0009,0.):vec2(0.,i==2?.0009:-.0009));w=H;}else q=st==2?p+L1.xy/L1.z*dz*.62:p;
    float e=shp(w,q);
    if(st==0){if(e<0.){H=i;p=q;d=e;z=zj;i=0;st=d>-bev(H)?1:2;if(st==2&&H==0)break;}else{i++;if(i==N){st=2;i=0;z=0.;}}}
    else if(st==1){if(i<2)g.x+=i==0?e:-e;else g.y+=i==2?e:-e;i++;if(i==4){g/=max(length(g),1e-5);n=normalize(vec3(g*(1.+d/bev(H))*1.25,1.));st=2;i=0;if(H==0)break;}}
    else if(st==2){sh*=smoothstep(-.010-dz*.10,.006+dz*.16,e);st=3;}
    else{ao*=mix(1.,smoothstep(-.10,.05+dz*.35,e),.55);st=2;i++;if(i>=H)break;}}
  vec3 V=normalize(vec3(-s0*.42-cam*.3,1.)),r=reflect(-V,n);float df=max(dot(n,L1),0.);vec3 key=mix(CA,vec3(1.),.55)*2.1,amb=vec3(.055,.060,.075)+CB*.035;
  vec3 gold=vec3(1.,.70,.34),steel=vec3(.80,.82,.86);float nb=n3(vec3(p*900.,1.));
  if(H==N){/* Base plate: small round brush marks laid over each other. */vec2 q=s0;p=q;float best=0.;vec2 c0=vec2(0);vec2 g=q*17.;for(int k=0;k<9;k++){vec2 id=floor(g)+vec2(float(k%3-1),float(k/3-1));vec2 c=id+.5+vec2(.5*mod(id.y,2.),0.);float o=h2(id).x+id.x*.0;if(length(g-c)<.74&&id.x+id.y*31.+1e3>best){best=id.x+id.y*31.+1e3;c0=c;}}float l=length(g-c0);float f=per(g,c0,26.,n);float br=.75+.5*n3(vec3(l*70.,best,1.));vec3 m=vec3(.46,.45,.46);col=m*(amb*1.2+key*(sh*(.16+.52*f*br*smoothstep(.0,.12,l))))*(.75+.35*smoothstep(.74,.60,l));col*=ao*.75;}
  else if(H==0){/* Jewels in gold rings, blued screws. */float js=ax(p,0);if(js<.036){vec2 c=X1;float m=length(p-X1);if(length(p-X2)<m){m=length(p-X2);c=X2;}if(length(p-X3)<m){m=length(p-X3);c=X3;}if(length(p-X4)<m){m=length(p-X4);c=X4;}if(length(p-XB)<m){m=length(p-XB);c=XB;}vec2 q=(p-c)/.034;
      if(m<.0225){vec2 v=(p-c)/.0225;float r2=dot(v,v);float dome=sqrt(max(1.-r2*.7,0.));n=normalize(vec3(v*.75,dome));r=reflect(-V,n);vec3 ru=vec3(.95,.035,.12);col=ru*(.10+.95*pow(clamp(dot(v,-L1.xy)*.55+.55,0.,1.),2.)+.30*smoothstep(.95,.4,r2)*n3(vec3(v*3.+T*.1,1.)))*1.15;col+=room(r)*.32;float ho=smoothstep(.30,.24,length(v));col=mix(col,vec3(.03,.0,.005),ho);float pv=smoothstep(.20,.13,length(v));vec3 np=normalize(vec3(v*5.,1.));col=mix(col,steel*room(reflect(-V,np))*1.3+.02,pv);}
      else{float k=(m-.0285)/.0065;n=normalize(vec3(normalize(p-c)*k*.9,1.));col=gold*(room(reflect(-V,n))*.9+amb+key*.16*max(dot(n,L1),0.));}}
    else{vec2 c=vec2(0),v;float m=9.;vec2 L[10]=vec2[10](vec2(-.70,.13),vec2(-.20,.265),vec2(-.715,.44),vec2(-.075,.43),vec2(.12,.42),vec2(.335,.44),vec2(.69,.43),vec2(.02,-.44),vec2(.26,-.455),vec2(.745,-.43));float id=0.;for(int k=0;k<10;k++)if(length(p-L[k])<m){m=length(p-L[k]);c=L[k];id=float(k);}v=rt(p-c,id*1.7);float sl=smoothstep(.0042,.0032,abs(v.y));vec3 bl=mix(vec3(.05,.12,.55),vec3(.12,.30,.95),.5+.5*n.y);n=normalize(n+vec3((p-c)*5.,0.));r=reflect(-V,n);col=bl*(room(r)*1.5+amb*1.2+key*.10)+room(r)*.10;col=mix(col,vec3(.004,.006,.02)+bl*.10*smoothstep(.0,.004,v.y),sl);}
    col*=.35+.65*sh;}
  else if(H==2||H==3){/* Bridges with stripes and a polished edge. */float x=dot(p,normalize(vec2(.80,.60)))*15.;float f=fract(x);float st=mix(smoothstep(0.,.9,f),smoothstep(1.,.9,f),step(.9,f));vec2 dir=normalize(vec2(-.60,.80));float br=n3(vec3(dot(p,dir)*14.,dot(p,dir.yx*vec2(1.,-1.))*1100.,1.));vec3 m=mix(vec3(.62,.60,.60),vec3(.80,.76,.72),.5);float sp=pow(st,2.2)*(.75+.5*br);col=m*(amb*1.6+key*sh*(.17+.30*sp))+m*room(vec3((f-.5)*.9*dir.y+.05,(f-.5)*.9*-dir.x+.1,.8))*.10;
    if(d>-.0085){r=reflect(-V,n);col=gold*(room(r)*1.25+amb*1.4+key*.12*sh);}else if(d>-.0100)col*=.45;}
  else if(H==4){col=mix(vec3(.10,.16,.50),steel,.25)*(room(r)*.8+amb+key*(.25+.5*per(p,XB,40.,n))*sh);}
  else{bool br=H==5||H==9||H==11||H==13||H==16;vec3 m=br?gold:steel*vec3(.95,.97,1.);if(H==5)m=vec3(1.,.78,.48);vec2 c=axis(H);if(H==1)c=length(p-XR)-.158<length(p-XC)-.094?XR:XC;if(H==7)c=vec2(.56,.30);float rr=length(p-c);float ln=n3(vec3(rr*820.,1.,float(H)));float e=br?16.:22.;float f=per(p,c,e,n);
    if(H==1){/* Sunray cut in a spiral. */vec2 q=p-c;float a=atan(q.y,q.x)+rr*22.;f=pow(.5+.5*cos(a*2.+1.2),9.)+.3*pow(.5+.5*cos(a*2.+4.),7.);ln=n3(vec3(a*60.,rr*40.,1.));}
    if(H==15){vec2 q=p-X0;float a=atan(q.y,q.x);ln=.4+.6*n3(vec3(rr*620.,2.,1.));m=mix(gold,vec3(1.,.86,.62),.35);float g1=abs(fract(rr*26.)-.5);if(rr>.10&&rr<.33){vec2 w=rt(q,G0.x);float aa=atan(w.y,w.x);float wv=cos(aa*36.+rr*60.)*cos(aa*36.-rr*60.);n=normalize(vec3(normalize(q)*.12*sin(aa*36.+rr*60.)+vec2(-q.y,q.x)/rr*.16*sin(aa*36.-rr*60.),1.));f=per(p,c,16.,n)*.8+.16*pow(max(dot(n,normalize(L1+V)),0.),40.)*(.5+.5*wv);}if(rr<.10&&rr>.03){f*=.9;}}
    r=reflect(-V,n);bool edge=d>-bev(H);col=m*(amb*1.1+key*sh*(br?.10:.07)*df+key*sh*f*(.45+.55*ln)*(br?.62:.55))+m*room(r)*(edge?.85:.16);
    /* Fine rings turned into the wheels. */
    if(br&&H!=5&&!edge)col*=.86+.14*smoothstep(.0,.0012,abs(rr-(H==16?.40:.0))-.0008);
    /* Axle. */
    if(H!=1&&H!=7&&H!=5&&rr<.021){vec3 np=normalize(vec3((p-c)/.021*.9,.7));col=steel*(room(reflect(-V,np))*1.1+amb);}
    col*=mix(1.,ao,.85);}
  if(H>0)col*=mix(.70,1.,ao);
  /* Dust in the light, a slow gleam that passes over the metal. */
  float gl=dot(s0,normalize(vec2(.8,.45)))-(fract(T*.055)*3.4-1.7);col*=1.+.55*exp(-gl*gl*26.);
  for(int i=0;i<4;i++)if(K[i].w>.5){float l=length(s0-K[i].xy);col*=1.+(1.-K[i].z)*1.3*exp(-l*l*22.);}
  col*=1.-.52*smoothstep(.40,1.02,length(s0*vec2(.85,1.)));O=vec4(tone(col*.92),1);}
