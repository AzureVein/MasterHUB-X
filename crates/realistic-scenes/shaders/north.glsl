uniform sampler2D A,B,C;
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02);}
float surge(float x){float g=0.;for(int i=0;i<4;i++)if(K[i].w>.5){float w=abs(x-K[i].x)-K[i].z*1.25;g+=exp(-w*w*22.)*(1.-K[i].z);}return g;}
/* Curtains: folds that wander, with thin rays in them. */
float curt(vec2 p){float w=0.,a=1.;vec2 q=p;q.x+=.55*sin(p.y*1.3+T*.11)+.30*sin(p.y*2.9-T*.17);q.y+=.35*sin(p.x*1.7+T*.07);float n=n3(vec3(q*vec2(1.05,.42)+vec2(T*.03,0),T*.05));float r=1.-abs(2.*n-1.);w=pow(r,13.);n=n3(vec3(q*vec2(1.9,.7)+vec2(4.,-T*.04),T*.06+3.));r=1.-abs(2.*n-1.);w+=.5*pow(r,17.);return w;}
void main(){vec2 s=board(),uv=s/vec2(1.5714,1.)+.5;vec3 f=normalize(vec3(.03,.165,1.)),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r),rd=normalize(f*1.25+r*s.x+u*s.y);
  vec3 col=mix(vec3(.018,.050,.085),vec3(.004,.010,.032),smoothstep(0.,.55,rd.y));for(int k=Z;k<2;k++){vec2 q=s*(k==0?52.:100.),i=floor(q);float h=h2(i+float(k)*9.).x;vec2 z=fract(q)-.5-.5*(h2(i+3.)-.5);col+=step(.92,h)*smoothstep(.11,.0,length(z))*vec3(.85,.92,1.)*(k==0?1.:.45)*(.6+.4*sin(T*(1.+3.*h)+h*70.));}
  float sg=surge(s.x);vec4 cv=texture(C,uv);cv.x=clamp(cv.x*1.02,0.,1.);
  if(cv.x<.99&&rd.y>.0){vec3 au=vec3(0);float dj=h1(vec3(gl_FragCoord.xy,1.));for(int i=Z;i<44;i++){float h=(float(i)+dj)/44.,a=1.+1.5*h;vec2 p=rd.xz*(a/(rd.y+.16));float c=curt(p*.62+vec2(1.3,0.));float ray=.25+1.35*pow(n3(vec3(p.x*13.,p.y*4.,T*.5)),1.6);float v=exp(-h*3.1)*smoothstep(0.,.05,h);au+=mix(CA,CB*1.15,smoothstep(.12,.75,h))*c*ray*v;}au*=.13*(.65+.75*PW)*(1.+.7*BE)*smoothstep(.0,.16,rd.y)*(1.+2.6*sg);col+=au+CA*.05*exp(-rd.y*5.);}
  /* Far forest. */
  float fy=-.185+.012*n3(vec3(s.x*7.,1.,1.))+.022*pow(abs(fract(s.x*31.+n3(vec3(s.x*9.,3.,1.)))-.5)*2.,1.5)*(.5+n3(vec3(floor(s.x*31.),2.,2.)));col=mix(col,vec3(.010,.028,.036),smoothstep(.004,-.004,s.y-fy));
  float wv=.75+.35*n3(vec3(s.x*2.2+T*.12,T*.16,2.))+.25*sin(T*.4+s.x*2.);vec3 sky=(mix(CA,CB,.22+.25*n3(vec3(s.x*1.5-T*.08,T*.1,7.)))*.31*(.65+.75*PW)*(1.+.5*BE)*(1.+1.9*sg)+vec3(.035,.075,.14))*wv;
  vec3 a=dec(texture(A,uv).rgb),b=dec(texture(B,uv).rgb)/3.;float cf=.95+.05*sin(T*5.)*sin(T*2.1);vec3 fg=a*sky*.62+b*1.75*cf;
  vec2 q=s*150.,i=floor(q);float gl=step(.985,h2(i).x)*smoothstep(.35,.0,length(fract(q)-.5))*pow(max(sin(T*1.3+h2(i+2.).y*40.),0.),8.);fg+=gl*cv.y*(sky*1.2+.1);fg=mix(fg,CA*.045+vec3(.01,.03,.045),cv.z*.35);col=mix(col,fg/max(cv.x,.2),smoothstep(.02,.98,cv.x));
  /* Smoke from the chimney, light snow. */
  {vec2 d=s-vec2(.296,.055);float y=d.y/.42;if(y>0.&&y<1.){float x=d.x-.16*y*y-.025*y*sin(y*8.-T*.7)-.012*sin(y*19.-T*1.3)*y;float w=.010+.060*y;float m=exp(-x*x/w/w)*smoothstep(0.,.05,y)*pow(1.-y,1.5)*(.25+1.2*fb(vec3(d*vec2(20.,13.)-vec2(0,T*.55),T*.12)));col=mix(col,sky*.55+vec3(.05,.05,.06)+vec3(1.,.5,.2)*.10*exp(-y*9.),clamp(m*.75,0.,1.));}}
  for(int k=Z;k<3;k++){float z=float(k);vec2 p=s*(17.-4.5*z)+vec2(T*(.25+.1*z)+.4*sin(T*.4+z),T*(.75+.2*z)),g=floor(p),h=h2(g+z*13.);col+=step(.70,h.x)*smoothstep(.075,.015,length(fract(p)-.2-.6*h))*(sky*.5+.10)*(.45+.25*z);}
  col*=1.-.35*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*1.15),1);}
