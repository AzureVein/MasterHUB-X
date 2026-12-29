/* Mountains from noise with its slopes, so that steep rock stays bare and snow lies on the rest. */
vec3 nd(vec2 x){vec2 i=floor(x),f=fract(x),u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);float a=w1(vec3(i,1.)),b=w1(vec3(i+vec2(1,0),1.)),c=w1(vec3(i+vec2(0,1),1.)),d=w1(vec3(i+vec2(1,1),1.));return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y,du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));}
float rock(vec2 p,int o){float a=0.,b=1.;vec2 d=vec2(0),q=p;for(int i=Z;i<o;i++){vec3 n=nd(q);d+=n.yz;a+=b*n.x/(1.+dot(d,d));b*=.5;q=mat2(1.6,-1.2,1.2,1.6)*q;}return a;}
float land(vec2 p,int o){float r=length((p-vec2(.75,6.1))*vec2(1.,.8));float peak=2.75*exp(-r*r*.20)+.95*exp(-r*1.15);float side=1.15*exp(-pow(length(p-vec2(-3.5,8.2)),2.)*.16)+.9*exp(-pow(length(p-vec2(5.6,9.4)),2.)*.14);return (rock(p*.85+3.,o)-.55)*(.95+.30*peak)+peak+side-.55;}
void main(){vec2 s=board();float el=.012*sin(T*.07);vec3 e=vec3(-.30+.10*sin(T*.045),1.32+el,-.6),d=normalize(vec3(s.x,s.y+.03,1.12));vec3 su=normalize(vec3(-.86,.33,.10));
  float y=d.y;vec3 hz=mix(CA*.80,vec3(1.,.55,.32),.62),sk=mix(hz,CB*.42+CA*.06,smoothstep(-.02,.26,y));sk=mix(sk,CB*.13,smoothstep(.12,.58,y));float gl=exp(-dot(s-vec2(-.95,.05),s-vec2(-.95,.05))*2.1);sk+=vec3(1.,.66,.42)*gl*.42*(1.+.4*BE);
  vec2 g=d.xy*92.,ci=floor(g);float r=h1(vec3(ci,7.));sk+=step(.962,r)*smoothstep(.17,0.,length(fract(g)-.5-.5*(h2(ci)-.5)))*smoothstep(.12,.42,y)*(.55+.3*sin(T*1.4+r*300.));
  float cl=fb(vec3(s.x*1.6+T*.018,s.y*6.5-s.x*.5,T*.012));sk=mix(sk,mix(CA,vec3(1.,.74,.62),.45)*.92,smoothstep(.50,.84,cl)*.50*smoothstep(-.05,.1,y)*smoothstep(.42,.12,y));
  float t=1.4,h=0.,ok=0.;for(int i=Z;i<110;i++){vec3 p=e+d*t;h=p.y-land(p.xz,5);if(h<.0013*t){ok=1.;break;}if(t>17.||(p.y>4.6&&d.y>0.))break;t+=h*.42+.0015*t;}
  vec3 col=sk;if(ok>.5){vec3 p=e+d*t;float E=.0016*t+.0012;float l=land(p.xz,9);vec3 n=normalize(vec3(l-land(p.xz+vec2(E,0),9),E,l-land(p.xz+vec2(0,E),9)));vec3 N=normalize(vec3(land(p.xz-vec2(.07,0),5)-land(p.xz+vec2(.07,0),5),.14,land(p.xz-vec2(0,.07),5)-land(p.xz+vec2(0,.07),5)));
    float sh=1.,q=.05;for(int i=Z;i<26;i++){vec3 c=p+su*q;float k=c.y-land(c.xz,4);sh=min(sh,11.*k/q);if(sh<0.)break;q+=clamp(k,.05,.5);if(q>6.)break;}sh=smoothstep(0.,1.,clamp(sh,0.,1.));
    float sn=smoothstep(.40,.60,n.y+.18*(fb(vec3(p.xz*5.,p.y*5.))-.5)+.05);vec3 ro=mix(vec3(.052,.055,.075),vec3(.145,.13,.135),fb(vec3(p.xz*3.,p.y*13.)));vec3 al=mix(ro,vec3(.86,.91,.97),sn);float li=max(dot(n,su),0.);
    vec3 sun=mix(vec3(1.35,.80,.50),CA*1.3,.22);col=al*(sun*1.75*li*sh+(CB*.42+CA*.10)*(.42+.42*n.y)+hz*.06*max(-n.x+.2,0.));col+=sn*sun*sh*pow(max(dot(reflect(d,N),su),0.),6.)*.12;vec3 gi=floor(p*70.);col+=sn*sh*step(.985,h1(gi))*vec3(1.,.95,.9)*.7*(.5+.5*sin(T*2.3+h1(gi+2.)*80.))*exp(-t*.16);
    /* Mist in the valleys. */
    float mi=smoothstep(1.55,.05,p.y+.35*fb(vec3(p.xz*.7+vec2(T*.05,0),T*.05)))*.78;col=mix(col,mix(hz*.72,CB*.40+CA*.16,.45),mi*(1.-exp(-t*.24)));col=mix(col,hz*.8,1.-exp(-t*.014));}
  /* The wind blows snow from the top, from the left to the right. */
  vec2 w=s-vec2(.075,.255);float pl=fb(vec3(w.x*5.-T*.75,w.y*13.-w.x*2.,T*.3));col+=mix(CA,vec3(1.),.5)*1.35*smoothstep(.40,.80,pl)*smoothstep(0.,.05,w.x)*exp(-max(w.x,0.)*4.6)*exp(-pow((w.y+w.x*.10)/(.012+.16*max(w.x,0.)),2.))*.72;
  /* Falling snow in depths; a press shakes a cloud of it. */
  for(int k=Z;k<4;k++){float f=float(k),z=34.-6.*f;vec2 q=s*z;q.y+=T*(1.15+.42*f);q.x-=T*(.65+.35*f)+.55*sin(T*.7+q.y*.45+f*2.);vec2 c=floor(q),h=h2(c+f*13.);if(h.x>1.06-.44*PW-.05*f){vec2 v=fract(q)-.5-.55*(h2(c+4.)-.5);col+=vec3(.90,.95,1.)*exp(-dot(v,v)*(340.-50.*f))*(.42+.12*f)*(.6+.5*h.y);}}
  for(int i=0;i<4;i++)if(K[i].w>.5){vec2 q=s-K[i].xy;float k=K[i].z;for(int j=Z;j<26;j++){vec2 h=h2(vec2(float(j),float(i)*3.+1.)),u=h2(vec2(float(j)+40.,2.));float a=h.x*6.283,sp=(.06+.30*u.x)*(1.-exp(-k*3.4))/.97;vec2 v=q-vec2(cos(a),sin(a))*sp+vec2(0,.17*k*k);col+=vec3(.92,.97,1.)*exp(-dot(v,v)*(9000.+16000.*u.y))*(1.-k)*1.3;}col+=CA*exp(-dot(q,q)*(60.-30.*k))*(1.-k)*(1.-k)*.35;}
  col*=1.-.34*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*.50),1);}
