uniform sampler2D A,B,C,D,E;uniform vec4 BM;
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02);}
vec2 U(vec2 s){return clamp(s/vec2(1.5714,1.)+.5,.001,.999);}
const vec3 ro=vec3(-.05,1.28,-3.2);
vec3 lit(vec3 a,vec3 b){b*=b;return b*(a.r/.7*vec3(1.,.70,.38)*.78*BM.y*(.8+.3*PW)+a.g/.7*mix(CA,vec3(1.),.35)*(.10+1.25*BM.x)+a.b/.7*mix(CB,vec3(1.),.25)*(1.+.4*BE));}
float drops(vec2 p){float h=0.;for(int k=Z;k<2;k++){vec2 q=p*(k==0?.62:1.1)+float(k)*7.,i=floor(q);float per=2.2+2.*h1(vec3(i,1.)),n=floor(T/per+h1(vec3(i,2.))),a=fract(T/per+h1(vec3(i,2.)))*per/2.;if(a>1.)continue;vec2 c=.3+.4*h2(i+n*3.);float w=length(fract(q)-c)-a*.62;h+=sin(w*58.)*exp(-w*w*190.)*(1.-a)*(1.-a);}return h;}
float wave(vec2 p){float h=0.;h+=.55*sin(p.x*1.9+p.y*1.3+T*.9)+.40*sin(p.x*-1.2+p.y*2.9-T*1.2)+.26*sin(p.x*4.6+p.y*-1.9+T*1.7)+.9*(n3(vec3(p*vec2(3.1,2.2),T*.55))-.5)+.45*(n3(vec3(p*vec2(8.,6.)+3.,T*.9))-.5);return h*.55;}
/* Boat of paper: hull, sail, candle. Returns color and cover. */
vec4 boat(vec2 q,float k){vec4 o=vec4(0);if(abs(q.x)>1.2||q.y<-.2||q.y>1.3)return o;vec3 pa=vec3(.90,.86,.78);float hull=max(max(-q.y,q.y-.42-.10*abs(q.x)),abs(q.x)-.42-q.y*1.15);float sail=max(-(q.y-.30),q.y-1.05+abs(q.x)*1.55);float e=.02;
  if(sail<e){float l=q.x<0.?1.0:.55;float gl=exp(-dot(q-vec2(.03,.42),q-vec2(.03,.42))*4.);o=vec4(pa*(l*.16+CA*1.1*gl*(q.x<0.?.9:.6)),smoothstep(e,-e,sail));}
  if(hull<e){float fo=abs(q.x)*.8+q.y*.4;vec3 c=pa*mix(.30,.12,smoothstep(-.2,.7,q.x+q.y*.3))*(.8+.3*step(q.x,0.));c+=CA*pa*.45*smoothstep(.18,.52,q.y);o=mix(o,vec4(c,1.),smoothstep(e,-e,hull));}
  return o;}
float caus(vec2 q,float v){vec2 w=vec2(0);float r=0.;for(int i=Z;i<3;i++){float n=n3(i<2?vec3(q*.42+float(i)*5.,T*.38):vec3(q+1.5*w,T*.48));if(i==0)w.x=n;else if(i==1)w.y=n;else r=n;}return pow(1.-abs(2.*r-1.),v);}
void main(){vec2 s=board();vec3 f=normalize(vec3(.055,.035,1.)),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r),rd=f*.92+r*s.x+u*s.y;vec4 c=texture(C,U(s));vec3 col;float t=ro.y/max(-rd.y,.004);vec3 p=ro+rd*t;float water=c.x,hot=0.;
  /* The boat drifts in slow curves. */
  vec2 bp=vec2(.10+.55*sin(T*.071),-.35+.75*sin(T*.053+1.));vec3 bv=vec3(bp.x,.0,bp.y)-ro;float bz=dot(bv,f);vec2 bs=vec2(dot(bv,r),dot(bv,u))/bz*.92;float bk=.21*.92/bz;
  vec3 dry=lit(dec(texture(A,U(s)).rgb),texture(B,U(s)).rgb);float ca=caus(water>.5?p.xz*3.4:s*vec2(22.,34.)+vec2(0.,T*.25),water>.5?6.:7.);
  /* Light thrown up by the water plays on the walls. */
  {float zone=smoothstep(.34,-.10,s.y)*(1.-smoothstep(.0,.9,c.y));dry*=1.+ca*zone*(.7+1.3*BM.x);}
  if(water>.01){vec2 e=vec2(.02,0.);vec3 hh=vec3(0);for(int i=Z;i<3;i++){vec2 o=p.xz+(i==1?e:i==2?e.yx:e.yy);float v=wave(o)*.42+drops(o)*.55;if(i==0)hh.x=v;else if(i==1)hh.y=v;else hh.z=v;}vec2 g=hh.yz-hh.x;
    for(int i=0;i<4;i++)if(K[i].w>.5){vec3 kd=f*.92+r*K[i].x+u*min(K[i].y,-.17);vec3 kp=ro+kd*(ro.y/-kd.y);vec2 v=p.xz-kp.xz;float l=length(v),x=l-K[i].z*4.2;float am=exp(-x*x*3.2)*(1.-K[i].z);g+=v/(l+.05)*sin(x*8.5)*am*.34;hot+=max(sin(x*8.5),0.)*am;}
    {vec2 v=p.xz-bp;float l=length(v);g+=v/(l+.1)*sin(l*17.-T*4.)*.035*exp(-l*2.6);}
    vec2 q=s+vec2(g.x*.55,abs(g.y)*-.35+g.y*.75)/(1.+t*.10);q.y=min(q.y,-.045);if(texture(C,U(q)).x<.5)q=s+vec2(g.x,g.y)*.12;q.y=min(q.y,-.045);
    vec3 rf=lit(dec(texture(D,U(q)).rgb),texture(E,U(q)).rgb);
    float cs=clamp(-normalize(rd).y+g.y*.45,0.02,1.),fr=.05+.95*pow(1.-cs,3.6);vec2 uq=s+g*.10;vec3 un=lit(dec(texture(A,U(uq)).rgb),texture(B,U(uq)).rgb)*vec3(.30,.66,.62)*exp(-vec3(.5,.15,.18)*1.2)+CB*.004;
    un*=.75+1.5*ca;
    col=mix(un,rf*1.12,clamp(fr*1.08+.10,0.,1.));col+=(CA*.35*BM.x+CB*.05)*hot*.22;
    /* Light of the candle and of the boat on the water. */
    {vec2 v=(s-bs)/bk;v.x+=g.x*2.2;v.y=-v.y+g.y*1.5;vec4 b=boat(v,0.);col=mix(col,b.rgb*.55,b.a*.62);vec2 k=p.xz-bp;col+=CA*.055/(dot(k,k)*3.+.18)*(.55+.45*sin(T*7.)*sin(T*3.1))*.8;}
    col=mix(dry,col,smoothstep(.1,.9,water));}
  else col=dry;
  {float bob=.03*sin(T*1.3);vec2 v=(s-bs)/bk;v.y-=bob;float an=.05*sin(T*1.1);v=mat2(cos(an),sin(an),-sin(an),cos(an))*v;vec4 b=boat(v,1.);col=mix(col,b.rgb,b.a);float fl=length((v-vec2(.03+.02*sin(T*9.),.62))*vec2(1.8,1.));col+=CA*(.9*exp(-fl*fl*60.)+.10*exp(-fl*2.4))*(.9+.1*sin(T*13.));}
  /* Fog in the beams of the train. */
  {float m=.75+.5*fb(vec3(s*3.-vec2(T*.06,0.),T*.09));col=mix(col,CB*.010+vec3(.020,.024,.020),smoothstep(.15,1.,c.y)*.42*m);for(int i=0;i<2;i++){vec2 h=vec2(i==0?.1295:.2590,-.109),d=s-h;float l=length(d);float an=atan(d.y,d.x);float ray=.6+.4*sin(an*9.+float(i)*2.)*sin(an*14.-T*.12);vec3 k=mix(CA,vec3(1.),.45);col+=k*BM.x*(.0040/(l*l+.0022)*.55+.21*exp(-l*5.5)*ray*m+.34*exp(-abs(d.y)*60.)*exp(-abs(d.x)*4.5));}
    float cone=smoothstep(.0,.5,length(s-vec2(.194,-.109)))*0.;col+=mix(CA,vec3(1.),.3)*BM.x*.03*m*smoothstep(.75,.0,length((s-vec2(.194,-.16))*vec2(.8,1.5)))+cone;}
  /* Drops falling from the vault. */
  for(int k=Z;k<2;k++){vec2 q=vec2(s.x*(26.+float(k)*14.)+float(k)*9.,s.y);float i=floor(q.x),h=h1(vec3(i,3.,float(k)));float y=fract(T*(.55+.3*h)+h*9.)*3.4;float yy=.52-y*y*.35;float a=smoothstep(.16,.0,abs(fract(q.x)-.5))*smoothstep(.040,.0,abs(s.y-yy))*step(.72,h);col+=a*vec3(.45,.5,.46)*(.3+.6*BM.x)*(1.-water);}
  col*=1.-.40*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*1.10),1);}
