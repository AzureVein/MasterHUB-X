/* Lightning: its place, how bright it is now and its number. The last ones come from presses. */
vec3 hit(int i){if(i<2){float P=5.7+3.1*float(i),n=floor(T/P),k=fract(T/P)*P;vec2 h=h2(vec2(n,float(i)*9.+2.));if(h.y>.45+.5*PW)return vec3(0);float b=exp(-k*9.)+.8*exp(-pow((k-.19)/.05,2.))+.5*exp(-pow((k-.33)/.07,2.));return vec3((h.x-.5)*1.45,min(b,1.)*1.15,n+float(i)*31.);}
  vec4 p=K[i-2];if(p.w<.5)return vec3(0);float k=p.z*1.3;return vec3(p.x,1.2*exp(-k*7.)+.9*exp(-pow((k-.21)/.06,2.)),floor(p.x*97.)+50.);}
const float HO=-.235;
float way(float y,float z){return .15*(n3(vec3(y*3.1,z,1.))-.5)+.075*(n3(vec3(y*9.,z,2.))-.5)+.03*(n3(vec3(y*27.,z,3.))-.5)+.012*(n3(vec3(y*70.,z,4.))-.5);}
float bolt(vec2 s,vec3 h){if(h.y<.02||s.y<HO||s.y>.42)return 0.;float cv=smoothstep(.40,.22,s.y+.10*(n3(vec3(s.x*9.,s.y*9.,h.z))-.5));float o=0.,x=h.x+way(s.y,h.z)-way(.3,h.z),d=abs(s.x-x);o=.0000026/(d*d*d+.0000009)+.0011/(d+.012);
  for(int k=0;k<4;k++){vec2 r=h2(vec2(h.z,float(k)+3.));float y0=.22-.38*r.x,q=y0-s.y;if(q<0.||q>.09+.14*r.y)continue;float X=h.x+way(y0,h.z)-way(.3,h.z)+(r.y>.5?1.:-1.)*q*(.45+.6*r.x)+way(s.y*1.7,h.z+float(k)*7.)-way(y0*1.7,h.z+float(k)*7.);float e=abs(s.x-X),f=1.-q/(.09+.14*r.y);o+=f*(.0000008/(e*e*e+.0000007)+.0004/(e+.012));}return min(o,3.)*h.y*cv;}
vec3 heaven(vec2 s,bool full){float h=s.y-HO+.035;vec2 p=vec2(s.x/(h*1.5+.12),.62/(h+.06));p.x+=T*.035;float z=T*.03;float n=fb(vec3(p*1.25,z)),m=fb(vec3(p*3.1+n*1.6,z*1.6+4.));float d=smoothstep(.22,.78,n*.68+m*.42);
  float up=fb(vec3(p*1.25+vec2(.0,.16),z));float side=clamp((n-up)*4.+.45,0.,1.);vec3 col=mix(CA*.10+vec3(.004,.006,.012),CA*.022,d);col+=CA*.13*side*(1.-.5*d);col+=mix(CA,CB,.4)*.17*exp(-h*7.);
  for(int i=0;i<6;i++){vec3 b=hit(i);if(b.y<.01)continue;vec2 c=s-vec2(b.x,.24);float l=exp(-dot(c*vec2(1.,1.35),c*vec2(1.,1.35))*7.);float vein=smoothstep(.35,.0,abs(m-.5))*.7+.45;col+=mix(CA,CB,.55)*b.y*(l*.62*vein*(.35+side)+.030+.02*side);if(full)col+=mix(CB,vec3(1.),.35)*bolt(s,b);}
  return col*(1.+.6*BE);}
/* Rain in three depths. */
float rain(vec2 s){float o=0.;for(int k=0;k<3;k++){float f=float(k),z=26.+22.*f;vec2 q=vec2(s.x+s.y*.13,s.y)*vec2(z,2.2+1.1*f);q.y+=T*(7.5-1.2*f);float c=floor(q.x);q.y+=h1(vec3(c,f,2.))*9.;float r=h1(vec3(c,floor(q.y),f+5.));vec2 g=fract(q);o+=step(1.-.55*(.35+PW),r)*smoothstep(.5,.0,abs(g.x-.5)*(2.6-.4*f))*smoothstep(0.,.35,g.y)*smoothstep(1.,.75,g.y)*(.55-.13*f);}return o;}
void main(){vec2 s=board();vec3 col;float fl=0.;for(int i=0;i<6;i++)fl+=hit(i).y;
  /* Far hills with a few houses, then a lake that shows everything upside down. */
  float hill=HO+.018+.028*fb(vec3(s.x*3.4+3.,1.,2.))+.012*n3(vec3(s.x*17.,3.,1.));
  if(s.y>HO){col=heaven(s,true);float in_=smoothstep(hill+.003,hill-.002,s.y);vec3 land=CA*.012+CA*.05*fl*smoothstep(hill-.03,hill,s.y);vec2 q=vec2(s.x*42.,1.);float r=h1(vec3(floor(q.x),4.,1.));float lamp=step(.80,r)*exp(-pow((fract(q.x)-.5)*4.2,2.)-pow((s.y-HO-.007-.010*fract(r*17.))*320.,2.));land+=vec3(1.,.62,.26)*lamp*1.3*(.8+.2*sin(T*3.+r*50.));col=mix(col,land,in_);col+=vec3(1.,.6,.25)*lamp*.12;}
  else{float dp=HO-s.y;vec2 w=vec2(n3(vec3(s.x*16./(1.+dp*3.),dp*70./(1.+dp*7.)-T*.9,T*.5))-.5,n3(vec3(s.x*9.,dp*110./(1.+dp*8.)+T*.6,T*.7))-.5);vec2 rp=ripple(s);vec2 m=vec2(s.x+w.x*(.035+.16*dp)+rp.x*.03,HO+dp*(1.05+w.y*.5)+.012+w.y*.05+rp.y*.03);m.y=max(m.y,HO+.004);col=heaven(m,false)*.50;
    for(int i=0;i<6;i++){vec3 b=hit(i);float e=s.x-b.x+w.x*.22;col+=mix(CB,vec3(1.),.2)*b.y*(exp(-e*e*160.)*.35*smoothstep(-.12,.38,w.y)+.02);}
    float r=h1(vec3(floor(s.x*42.),4.,1.));col+=vec3(1.,.55,.2)*step(.80,r)*exp(-pow((fract(s.x*42.)-.5+w.x*1.6)*3.,2.))*exp(-dp*17.)*.30*smoothstep(-.1,.3,w.y);
    /* Drops on the water. */
    for(int k=0;k<2;k++){vec2 q=vec2(s.x,dp*3.2)*(17.+9.*float(k))/(.45+dp*2.2);vec2 c=floor(q),h=h2(c+float(k)*4.);float t=fract(T*1.3+h.x),l=length(fract(q)-.5-.4*(h-.5));col+=(CA*.22+CB*.30*fl+.015)*smoothstep(.06,.0,abs(l-t*.36))*(1.-t)*.35;}}
  col+=(CA*.30+vec3(.05)+CB*.45*fl)*rain(s)*.42;col+=CA*.035*exp(-pow((s.y-HO)*9.,2.))*(1.+4.*fl);
  col*=1.-.38*smoothstep(.45,1.,length(s*vec2(.85,1.)));O=vec4(tone(col*.80),1);}
