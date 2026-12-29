uniform sampler2D A,B;uniform vec4 FF[16];
const vec2 MC=vec2(-.34,.20);
/* Clouds of stars. Whole numbers in the noise, so no card draws a seam in the dark sky. */
float hi(ivec2 i){uint n=uint(i.x+400)*1597334677u^uint(i.y+400)*3812015801u;n=(n^(n>>15u))*2246822519u;return float((n^(n>>13u))&65535u)/65535.;}
float dust(vec2 p){float a=.5,s=0.;for(int k=Z;k<5;k++){ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.-2.*f);s+=a*mix(mix(hi(i),hi(i+ivec2(1,0)),f.x),mix(hi(i+ivec2(0,1)),hi(i+ivec2(1,1)),f.x),f.y);p=p*2.03+vec2(3.1,1.7);a*=.5;}return s;}
void main(){vec2 s=board();float hz=-.105;vec3 col=mix(vec3(.022,.052,.085)+CB*.05,vec3(.006,.012,.040)+CB*.020,smoothstep(-.12,.45,s.y));
  float my=dot(s-vec2(.25,.2),normalize(vec2(.55,-.83)));float mw=exp(-my*my*22.);float cl=dust(s*4.1+vec2(11.3,7.7));col+=mix(vec3(.10,.12,.22),vec3(.20,.14,.20),cl)*mw*smoothstep(.35,.75,cl)*.55*smoothstep(-.05,.25,s.y);
  for(int k=Z;k<3;k++){vec2 q=s*(k==0?40.:k==1?75.:130.),i=floor(q);float h=h2(i+float(k)*9.).x;vec2 z=fract(q)-.5-.5*(h2(i+3.)-.5);col+=step(.92-.10*mw,h)*smoothstep(.12,.0,length(z))*vec3(.85,.92,1.)*(k==0?1.:k==1?.55:.35)*(.6+.4*sin(T*(1.+3.*h)+h*70.))*smoothstep(-.1,.1,s.y);}
  /* Moon. */
  vec2 m=(s-MC)/.062;float l=length(m);if(l<1.02){vec3 n=vec3(m,sqrt(max(1.-l*l,0.)));float se=smoothstep(.42,.62,fb(n*2.5+vec3(1.,2.,0.)));col=mix(col,vec3(.98,.95,.84)*(1.-.32*se)*(.75+.25*n.z)*(.85+.3*fb(n*9.)),smoothstep(1.02,.95,l));}col+=vec3(.60,.72,.95)*(.13*exp(-max(l-1.,0.)*.8)+.030*exp(-max(l-1.,0.)*.16));
  /* Hills, the far shore, water with the moon in it. */
  float h1_=hz+.055+.05*fb(vec3(s.x*2.6+3.,1.,1.));col=mix(col,vec3(.022,.048,.075)+CB*.03,smoothstep(.003,-.003,s.y-h1_)*.92);float tr=hz+.012+.030*fb(vec3(s.x*9.,2.,1.))+.022*n3(vec3(s.x*60.,1.,1.))*n3(vec3(s.x*14.,4.,1.));
  if(s.y<hz){float d=hz-s.y;float wv=n3(vec3(s.x*(14.-20.*d),d*160./(1.+d*6.)-T*.9,T*.5));vec3 w=mix(vec3(.035,.075,.115)+CB*.07,vec3(.010,.022,.045),smoothstep(0.,.22,d));w*=.8+.5*wv;float gx=(s.x-MC.x)/(.020+.36*d);w+=vec3(.85,.90,.92)*exp(-gx*gx)*smoothstep(.52,.80,wv)*.85*smoothstep(0.,.012,d);col=mix(w,vec3(.006,.014,.020),smoothstep(.030,.0,d)*.75);}
  else col=mix(col,vec3(.007,.017,.022),smoothstep(.002,-.002,s.y-tr));
  float mi=exp(-pow((s.y-hz-.004)/.034,2.))*(.35+.9*fb(vec3(s.x*3.-T*.03,s.y*10.,T*.05)));col+=(vec3(.16,.22,.30)+CB*.06)*mi*.55;
  /* Meadow: wind, light of the moon from behind, light of each firefly. */
  float up=clamp((s.y+.5)/.55,0.,1.);float gu=0.;for(int i=0;i<4;i++)if(K[i].w>.5){float w=length(s-K[i].xy)-K[i].z*.9;gu+=sin(w*16.)*exp(-w*w*20.)*(1.-K[i].z);}float wi=(.0075*sin(T*.9+s.x*4.)+.0035*sin(T*2.1+s.x*11.+s.y*5.)+.012*gu)*up*(.6+.8*PW);vec2 uv=(s+vec2(wi,0.))/vec2(1.5714,1.)+.5;vec3 a=texture(A,uv).rgb,b=texture(B,uv).rgb;a*=a;float cov=smoothstep(.03,.20,b.b),dep=clamp((b.b-.235)/.765,0.,1.);if(uv.y>.995)cov=0.;vec2 n=vec2(b.r-.5,b.g-.5)*2.;
  vec3 back=vec3(0);float occ=1.-cov*.0;vec3 li=vec3(.020,.032,.050)+CB*.018;vec2 md=normalize(MC-s);li+=vec3(.42,.52,.66)*(.10+.62*pow(clamp(dot(n,md)*.5+.55,0.,1.),2.2))*smoothstep(-.52,-.05,s.y)*.62;li*=.35+.65*up+.25*(1.-dep);
  vec3 fly=vec3(0),fr=vec3(0);for(int i=Z;i<16;i++){vec4 f=FF[i];vec2 d=f.xy-s;float r2=dot(d,d),dz=(f.z-dep)*.16;float q=r2+dz*dz;li+=CA*f.w*(1.+.4*BE)*.0032*exp(-r2*22.)/(q+.0012)*(.35+.65*clamp(dot(n,d/sqrt(r2+1e-4))*.7+.45,0.,1.));float c=(exp(-r2*60000./(.6+f.z))*2.6+.55*exp(-r2*4200.)+.040*exp(-sqrt(r2)*17.))*f.w;vec3 g=CA*c+vec3(1.,1.,.75)*exp(-r2*110000./(.6+f.z))*1.6*f.w;if(f.z>dep)fr+=g;else fly+=g;}
  for(int i=0;i<4;i++)if(K[i].w>.5){vec2 d=K[i].xy-s;float r2=dot(d,d),k=(1.-K[i].z);li+=CA*.007*k/(r2+.006);fr+=CA*.10*k*exp(-r2*60.);}
  col+=fly;vec3 gr=a*li*1.75;gr*=mix(1.,.10,smoothstep(-.20,-.48,s.y));col*=mix(1.,.12,smoothstep(-.25,-.33,s.y));col=mix(col,gr+fly*.10,cov)+fr;
  col*=1.-.38*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*1.2),1);}
