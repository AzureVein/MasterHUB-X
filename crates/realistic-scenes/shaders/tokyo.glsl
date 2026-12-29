uniform sampler2D A,B,C;
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02)*.5;}
vec2 U(vec2 s){return clamp(s/vec2(1.5714,1.)+.5,.001,.999);}
float wave=0.;
vec3 lit(vec2 u){vec3 g=dec(texture(A,u).rgb),t=texture(B,u).rgb;float z=texture(C,u).z;t=mix(vec3(1.),t*t,.85);float n=n3(vec3(T*11.,1.,1.)),k=1.-.45*step(.80,n)*step(.72,n3(vec3(T*.6,4.,1.)));float w=0.;for(int i=0;i<4;i++)if(K[i].w>.5){float e=z-K[i].z*.75;w+=exp(-e*e*60.)*(1.-K[i].z);}
  float zone=n3(vec3(floor(u.x*9.),floor(u.y*7.),floor(T*.5)));vec3 a=g.r*CA*k*(1.+.10*sin(T*2.1))+g.g*CB*(1.+.08*sin(T*1.3+1.))+g.b*vec3(1.,.50,.18)*(.95+.05*sin(T*5.)*sin(T*2.2));return a*t*(1.+.45*BE+2.2*w)*(.96+.08*zone);}
float drops(vec2 p){float h=0.;for(int k=Z;k<2;k++){vec2 q=p*(k==0?2.4:4.1)+float(k)*7.,i=floor(q);float per=.6+.5*h1(vec3(i,1.)),n=floor(T/per+h1(vec3(i,2.))),a=fract(T/per+h1(vec3(i,2.)));vec2 c=.25+.5*h2(i+n*3.);float w=length(fract(q)-c)-a*.42;h+=sin(w*60.)*exp(-w*w*500.)*(1.-a)*(1.-a);}return h;}
void main(){vec2 s=board();vec3 ro=vec3(.35,1.45,-1.2),f=normalize(vec3(-.045,.115,1.)),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r);vec2 q=s;vec4 c=texture(C,U(s));
  /* Water on the ground moves what it shows. */
  vec3 rd=f*1.02+r*s.x+u*s.y;float w=0.;if(c.x>.02&&rd.y<-.01){float t=ro.y/-rd.y;vec3 p=ro+rd*t;vec2 e=vec2(.012,0);float h0=drops(p.xz);vec2 g=vec2(drops(p.xz+e)-h0,drops(p.xz+e.yx)-h0)*(.35+.65*c.y);
    for(int i=0;i<4;i++)if(K[i].w>.5){vec3 kd=f*1.02+r*K[i].x+u*min(K[i].y,-.24);vec3 kp=ro+kd*(ro.y/-kd.y);vec2 v=(p.xz-kp.xz);float l=length(v),x=l-K[i].z*2.4;g+=v/(l+.05)*sin(x*19.)*exp(-x*x*9.)*(1.-K[i].z)*1.1;w+=max(sin(x*19.),0.)*exp(-x*x*9.)*(1.-K[i].z);}
    g+=.10*vec2(n3(vec3(p.xz*5.,T*1.4))-.5,n3(vec3(p.xz*5.+8.,T*1.4))-.5);q+=vec2(g.x*.055,g.y*.085)*c.x/(1.+t*.12);if(texture(C,U(q)).x<.5)q=s;}
  vec3 col=lit(U(q))*1.7;col*=1.+w*.5;
  /* Glow in the wet air. */
  vec3 bl=vec3(0);float a0=h1(vec3(gl_FragCoord.xy,2.))*.5;for(int i=Z;i<28;i++){float x=(float(i)+.5)/28.,a=float(i)*2.4+a0;vec3 v=lit(U(s+vec2(cos(a),sin(a))*x*x*.17));bl+=max(v-.12,0.)*(1.-x*.7);}col+=bl/28.*1.35;
  col=mix(col,(CA*.10+CB*.12+vec3(.02,.02,.04)),(1.-exp(-c.z*c.z*3.2))*.8*step(.001,c.z));
  /* Steam from a kitchen, rain at three depths. */
  {vec2 d=s-vec2(.30,-.12);float y=d.y/.46;if(y>0.&&y<1.){float x=d.x+.05*y-.03*y*sin(y*8.-T*.8);float wd=.02+.09*y;float m=exp(-x*x/wd/wd)*smoothstep(0.,.15,y)*(1.-y)*fb(vec3(d*vec2(13.,8.)-vec2(0,T*.45),T*.15));col+=m*(vec3(1.,.55,.28)*.20+CA*.14)*1.1;}}
  for(int k=Z;k<3;k++){float z=float(k);vec2 p=vec2(s.x+s.y*(.05+.012*z),s.y)*vec2(120.-z*38.,2.6-z*.6);float cx=floor(p.x),h=h1(vec3(cx,z,1.));p.y+=T*(5.2+z*1.3+h*1.8)+h*17.;float y=fract(p.y),l=h1(vec3(cx,floor(p.y),z+4.));float m=step(1.-.14-.34*PW,l)*smoothstep(.5,.05,abs(fract(p.x)-.5))*smoothstep(0.,.6,y)*smoothstep(1.,.92,y);col+=m*(bl/28.*1.3+.022)*(.55+.35*z);}
  col*=1.-.40*smoothstep(.45,1.05,length(s*vec2(.85,1.)));col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);O=vec4(pow(clamp(col,0.,1.),vec3(.4545)),1);}
