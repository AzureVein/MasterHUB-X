const vec3 ro=vec3(-1.30,1.27,-4.55);const float F=1.47;
void cam(out vec3 r,out vec3 u,out vec3 f){f=normalize(vec3(.390,-.062,.915));r=normalize(cross(vec3(0,1,0),f));u=cross(f,r);}
vec3 proj(vec3 p){vec3 r,u,f;cam(r,u,f);p-=ro;float z=dot(p,f);return vec3(vec2(dot(p,r),dot(p,u))/z*F,F/z);}
uniform vec3 TI;uniform sampler2D A,B,C,D,E;uniform float H;const vec2 W=vec2(2.7,2.);
vec3 fire(vec2 u,out float a){if(u.x<0.||u.x>1.||u.y<0.||u.y>1.){a=0.;return vec3(0);}vec2 e=vec2(1./640.,1./474.);float c=texture(D,u).x;vec2 g=vec2(texture(D,u+vec2(e.x,0)).x-texture(D,u-vec2(e.x,0)).x,texture(D,u+vec2(0,e.y)).x-texture(D,u-vec2(0,e.y)).x);float r=min(length(g)*5.,1.),b=smoothstep(.015,.42,c);float k=smoothstep(.22,.95,c);a=b*(.55+.45*k);return vec3(1.7,.40,.035)*b*(.55+.5*r)+vec3(1.35,.86,.17)*b*k*(.4+.8*r);}
vec3 heatC(float x){return vec3(x*1.5,x*x*.62+x*.1,x*x*x*.12);}
/* The place in the fire that a press points at, in the measure of the gas. */
vec2 hearthAt(vec2 k){vec3 r,u,f;cam(r,u,f);vec3 q=f*F+r*k.x+u*k.y;float t=(-.054-ro.z)/q.z;return vec2(clamp((ro.x+q.x*t)/.62,-.7,.7),clamp((ro.y+q.y*t-.2)/.62,.35,1.));}
float tall(float y){return y>.3?.3+(y-.3)/1.4:y;}
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02);}
/* A spark is a short bright line along its way: where it is now and where it was a moment ago. */
vec3 rise(float i,float q){float z=fract(h1(vec3(i,1.,2.))+q*(.14+.2*h1(vec3(i,2.,2.))));return vec3((h1(vec3(i,3.,2.))-.5)*(1.-.3*z)+sin(q*1.9+i*3.)*.06*z+sin(q*4.7+i)*.02*z,.45+z*.78,-.1);}
vec3 burst(float i,vec4 k,float q){float a=(h1(vec3(i,4.,k.x))-.5)*2.6,v=.5+1.1*h1(vec3(i,5.,k.x)),w=.3+1.5*h1(vec3(i,6.,k.x)),e=1.-pow(1.-q,2.2);return vec3(k.x*.8+sin(a)*v*e*.8+.03*sin(q*8.+i),.45+cos(a)*v*e*.62-.75*q*q,-.1-w*e*.7);}
float line(vec2 p,vec2 a,vec2 b){vec2 v=b-a,u=p-a;return length(u-v*clamp(dot(u,v)/max(dot(v,v),1e-8),0.,1.));}
vec3 glint(vec2 s,vec3 now,vec3 past,float a){float l=line(s,proj(now).xy,proj(past).xy);return vec3(1.,.72,.34)*smoothstep(.0028,.0008,l)*a*1.6+vec3(1.,.30,.05)*exp(-l*l*30000.)*a*.5;}
void main(){vec2 s=board(),uv=s/vec2(1.5714,1.)+.5;vec3 r,u,f;cam(r,u,f);vec3 rd=f*F+r*s.x+u*s.y;vec3 a=dec(texture(A,uv).rgb)/1.6,b=dec(texture(B,uv).rgb)/4.;vec4 c=texture(C,uv),m=texture(E,uv);float ht=c.y*c.y*1.6;
  float el=texture(D,vec2(.34,.3),7.).x*5.,er=texture(D,vec2(.64,.3),7.).x*5.;el=mix(.68,1.32,clamp(el,0.,1.));er=mix(.68,1.32,clamp(er,0.,1.));float cf=.94+.06*sin(T*6.)*sin(T*2.3);
  vec3 col=a*mix(er,el,c.x)*1.9*H+b*1.7*cf;
  col+=heatC(max(ht*(.7+1.5*smoothstep(.25,.8,n3(vec3(uv*vec2(60.,40.),T*.4))))-.05,0.))*1.3;
  /* Snow behind the window. */
  if(m.z>.02){float sn=0.;for(int i=Z;i<4;i++){float k=float(i),z=16.+9.*k;vec2 q=s*z+vec2(T*(.35-.12*k)+k*3.+.3*sin(T*.5+k),T*(1.5-.12*k));vec2 g=floor(q),h=h2(g+k*17.);float d=length(fract(q)-.2-.6*h);sn+=step(.45,h.x)*smoothstep(.13-.015*k,.03,d)*(.75-.14*k);}col+=vec3(.30,.38,.50)*sn*m.z*.5;}
  /* Fire behind and between the logs. */
  float fa;vec3 p;float t;t=(.206-ro.z)/rd.z;p=(ro+rd*t-vec3(0,.2,0))/.62;if(m.y>.01){vec3 e=fire(vec2(.5-p.x/W.x*1.08,(tall(p.y)-.02)/W.y*1.12),fa);col=col*(1.-.45*fa*m.y)+e*.62*m.y;}
  t=(-.054-ro.z)/rd.z;p=(ro+rd*t-vec3(0,.2,0))/.62;vec2 fu=vec2(.5+p.x/W.x,tall(p.y)/W.y);if(m.x>.01){vec3 e=fire(fu,fa);col=col*(1.-.55*fa*m.x)+e*m.x;}
  float gl=0.;for(int i=3;i<8;i++)gl+=textureLod(D,clamp(fu,0.,1.),float(i)).x*(i<5?.9:1.1);vec2 ou=max(abs(fu-.5)-.5,0.);gl*=exp(-dot(ou,ou)*40.);col+=vec3(1.,.36,.07)*gl*.07;
  /* Candle flames: in the lantern, on the table, by the window. */
  for(int i=Z;i<3;i++){vec3 k=i==0?vec3(.98,1.842,-.66):i==1?vec3(.86,.642,-2.0):vec3(1.93,1.022,-1.12);vec3 o=proj(k);float w=T*(1.3+.2*float(i))+float(i)*4.;vec2 d=(s-o.xy)/(o.z*.030);d.x+=.10*sin(w*1.7)*max(d.y,0.)+.05*sin(w*5.);d.y/=1.+.1*sin(w*3.1);float y=d.y/2.1,ww=.72*sqrt(max(y,0.))*(1.-y);float x=ww>0.?1.-smoothstep(ww*.55,ww,abs(d.x)):0.;x*=step(0.,y)*step(y,1.);col+=x*mix(vec3(.6,.4,.5),vec3(2.6,1.75,.7),smoothstep(0.,.3,y));float dd=length(d-vec2(0,1.));col+=vec3(1.,.5,.16)*(.20*exp(-dd*dd*.35)+.07*exp(-dd*.45))*(.9+.1*sin(w*4.));}
  /* Steam over the teapot. */
  {vec3 o=proj(vec3(.435,.715,-1.965));vec2 d=(s-o.xy)/o.z;float y=d.y/.42;if(y>0.&&y<1.){float x=d.x+.05*y*sin(y*7.-T*1.1)+.03*y*sin(y*13.-T*1.7+2.);float w=.012+.055*y;float st=exp(-x*x/w/w)*smoothstep(0.,.08,y)*(1.-y)*(1.-y)*(.35+1.1*fb(vec3(d*vec2(26.,13.)-vec2(0,T*1.1),T*.25)));col+=vec3(.62,.46,.36)*st*.17;}}
  for(int i=Z;i<14;i++){if(float(i)>3.+12.*PW)break;float k=float(i),z=(rise(k,T).y-.45)/.78;vec3 past=rise(k,T-.035);if(past.y<=rise(k,T).y)col+=glint(s,rise(k,T),past,pow(1.-z,1.4)*(.5+.4*sin(T*17.+k)));}
  for(int j=Z;j<4;j++)if(K[j].w>.5&&K[j].z<1.)for(int i=Z;i<18;i++){float k=float(i),q=K[j].z;vec4 h=vec4(hearthAt(K[j].xy).x*.62,0.,0.,0.);col+=glint(s,burst(k,h,q),burst(k,h,max(0.,q-.03)),pow(1.-q,1.4)*(.6+.4*sin(q*60.+k)));}
  col*=TI;col*=1.-.42*smoothstep(.5,1.05,length(s*vec2(.85,1.05)));col*=1.08;col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);col=pow(clamp(col,0.,1.),vec3(.4545));col.g*=1.-.15*smoothstep(.5,.95,col.r)*(1.-smoothstep(.4,.8,col.b));O=vec4(col,1);}
