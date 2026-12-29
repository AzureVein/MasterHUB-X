uniform sampler2D A,B,C;uniform vec4 LP;
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02);}
vec2 U(vec2 s){return clamp(s/vec2(1.5714,1.)+.5,.001,.999);}
vec3 WW;
vec3 lit(vec2 s){vec2 u=U(s);vec3 a=dec(texture(A,u).rgb),b=dec(texture(B,u).rgb);float dr=smoothstep(.3,.7,texture(C,u).x);return dot(a,WW)*vec3(1.,.965,.93)+b.r*CA*(1.05+.12*sin(T*.7)+.5*BE)+b.g*mix(CB,vec3(1.),.06)*(1.05+.12*sin(T*.7+2.)+.5*BE)+b.b*vec3(1.,.95,.86)*max(LP.x*1.1,dr*(.55+.10*sin(T*1.1)));}
void main(){vec2 s=board();vec3 ro=vec3(-3.55,.98,-5.15),f=normalize(vec3(.02,.60,-.12)-ro),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r),rd=normalize(f*1.72+r*s.x+u*s.y);
  /* The three lamps take turns: light runs over the car from back to front. */
  float ph=fract(T/8.5)*5.6-1.3;vec3 k=vec3(ph,ph-1.,ph-2.);WW=(.20+(.55+.75*PW)*exp(-k*k*1.7))*vec3(1.,1.1,.8);
  vec4 c=texture(C,U(s));vec3 col=lit(s)*2.5;
  /* Wet shine on the floor moves a little, waves of a touch run over it. */
  if(c.z>.9){vec2 g=.0016*vec2(n3(vec3(s*vec2(30.,60.),T*.4))-.5,n3(vec3(s*vec2(30.,60.)+9.,T*.4))-.5)+ripple(s)*.010;col=lit(s+g)*2.5;}
  vec3 bl=vec3(0);float a0=h1(vec3(gl_FragCoord.xy,2.))*.5;for(int i=Z;i<22;i++){float x=(float(i)+.5)/22.,a=float(i)*2.4+a0;bl+=max(lit(s+vec2(cos(a),sin(a))*x*x*.028)-.35,0.)*(1.-x*.7);}col+=min(bl/22.,vec3(2.))*.32;
  /* Glow of the two lines of light on the walls. */
  {vec2 a=vec2(-.80,.222),b=vec2(0.,.190),v=s-a;b-=a;float d=length(v-b*clamp(dot(v,b)/dot(b,b),0.,1.));col+=CB*(.42*exp(-d*24.)+.16*exp(-d*6.5))*(1.-.75*smoothstep(.2,.5,c.z)*(1.-step(.9,c.z)));a=vec2(.262,.182);b=vec2(.80,.208)-a;v=s-a;d=length(v-b*clamp(dot(v,b)/dot(b,b),0.,1.));col+=CA*(.42*exp(-d*24.)+.16*exp(-d*6.5))*(1.-.75*smoothstep(.2,.5,c.z)*(1.-step(.9,c.z)));}
  /* Haze near the floor, light of the lamps in it. */
  float hz=fb(vec3(s*vec2(2.6,5.)-vec2(T*.05,0.),T*.07));col+=(CB*.030+CA*.022*smoothstep(-.2,.7,s.x)+vec3(.012)*dot(WW,vec3(1)))*smoothstep(.30,-.35,abs(s.y+.12)-.10)*smoothstep(.30,.75,hz)*1.3;
  /* Beams, followed through the haze. */
  if(LP.x>.01){vec3 be=vec3(0);float dj=h1(vec3(gl_FragCoord.xy,floor(T*20.)));float far=c.z>.9?1.02/max(-rd.y,.05):c.y*14.7;far=min(far,9.);for(int i=Z;i<20;i++){float t=(float(i)+dj)/20.*far;vec3 p=ro+rd*t;for(int j=0;j<2;j++){float sg=j==0?-1.:1.;vec3 q=p-vec3(sg*.60,.56,-2.2);float l=length(q);float co=dot(q/l,normalize(vec3(sg*.12,-.085,-1.)));be+=smoothstep(.93,.995,co)/(l*l*.55+.25)*(.55+.9*n3(p*2.2-vec3(T*.3,0.,0.)));}}col+=be/20.*far*vec3(1.,.95,.86)*LP.x*.24;}
  for(int j=0;j<2;j++){float sg=j==0?-1.:1.;vec3 q=vec3(sg*.60,.565,-2.12)-ro;float z=dot(q,f);vec2 h=vec2(dot(q,r),dot(q,u))/z*1.72,d=s-h;float l=length(d),w=j==0?1.:.55;float an=atan(d.y,d.x);col+=vec3(1.,.95,.88)*LP.x*w*(.0030/(l*l+.0028)*.75+.17*exp(-l*5.)*(.65+.35*sin(an*8.+1.)*sin(an*13.))+.75*exp(-abs(d.y)*75.)*exp(-abs(d.x)*3.6));col+=CB*w*LP.x*.35*exp(-abs(d.y)*130.)*exp(-abs(d.x)*1.6);}
  for(int m=Z;m<2;m++){float z=float(m);vec2 p=s*(10.-3.*z)+vec2(T*.10+z,.3*sin(T*.2+z*2.)-T*.05),g=floor(p),q=h2(g+z*13.);col+=step(.62,q.x)*smoothstep(.030,.008,length(fract(p)-.2-.6*q))*(CB*.12+CA*.08+vec3(.10)*dot(WW,vec3(1.))+LP.x*.35)*(.5+.5*sin(T*.7+q.y*40.));}
  col*=1.-.35*smoothstep(.55,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*1.1),1);}
