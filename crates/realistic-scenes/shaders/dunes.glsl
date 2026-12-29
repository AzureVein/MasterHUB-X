/* Sand that the wind has shaped: long ridges, steep on one side. */
float crest(float x){x=fract(x);return x<.72?smoothstep(0.,1.,x/.72):1.-smoothstep(0.,1.,(x-.72)/.28);}
float land(vec2 p){vec2 q=p+vec2(1.1*n3(vec3(p*.23,1.)),1.7*n3(vec3(p*.17+4.,2.)));float a=crest(q.x*.17+q.y*.105+.35*n3(vec3(p*.13,6.))),b=crest(q.x*.12-q.y*.31+.3);return 1.15*a*(.45+.9*n3(vec3(p*.11+9.,3.)))+.42*b*n3(vec3(p*.21+2.,5.))+.10*n3(vec3(p*.9,1.));}
float fine(vec2 p){float w=n3(vec3(p*.8,3.))*2.6;return .5+.5*sin((p.x*.7+p.y*1.4)*17.+w*5.+.6*n3(vec3(p*5.,1.)));}
void main(){vec2 s=board();vec2 rp=ripple(s);float far=T*.055;vec3 e=vec3(far,1.95,-3.2+far*.25),d=normalize(vec3(s.x,s.y-.09,1.05));vec3 su=normalize(vec3(-.50,.135,1.));
  float sd=max(dot(d,su),0.),y=d.y;vec3 hz=CA*.24+vec3(.60,.17,.060),mid=CB*.40+vec3(.05,.0,.03),top=CB*vec3(.07,.09,.40)+vec3(.010,.008,.055);vec3 sk=mix(hz,mid,smoothstep(-.02,.22,y));sk=mix(sk,top,smoothstep(.12,.56,y));
  /* Thin clouds with the light from below, and the first stars. */
  float cl=fb(vec3(d.x/(y+.16)*1.1+T*.012,.75/(y+.16),T*.01));sk+=mix(CA,CB,.45)*smoothstep(.50,.80,cl)*smoothstep(.02,.12,y)*smoothstep(.5,.16,y)*.42;
  vec2 g=d.xy*78.,ci=floor(g);float r=h1(vec3(ci,7.));sk+=vec3(1.)*step(.955,r)*smoothstep(.17,.0,length(fract(g)-.5-.5*(h2(ci)-.5)))*smoothstep(.22,.5,y)*(.35+.4*sin(T*1.7+r*400.));
  sk+=CA*pow(sd,18.)*.55+vec3(1.,.80,.48)*pow(sd,240.)*.9;sk+=vec3(1.,.93,.75)*smoothstep(.99925,.99950,sd)*3.*(1.+.35*BE);
  float t=.4,h=0.,ok=0.;for(int i=Z;i<96;i++){vec3 p=e+d*t;h=p.y-land(p.xz);if(h<.0016*t){ok=1.;break;}if(t>46.||p.y>2.6&&d.y>0.)break;t+=h*.52+.004*t;}
  vec3 col=sk;if(ok>.5){vec3 p=e+d*t;float E=.004*t+.004;float l=land(p.xz);vec3 n=normalize(vec3(l-land(p.xz+vec2(E,0)),E,l-land(p.xz+vec2(0,E))));float near=exp(-t*.16);float f0=fine(p.xz),f1=fine(p.xz+vec2(.012,.02));n=normalize(n+vec3(.5,0,.8)*(f0-f1)*.55*near);
    float sh=1.,q=.06;for(int i=Z;i<22;i++){vec3 c=p+su*q;float k=c.y-land(c.xz);sh=min(sh,9.*k/q);if(sh<.0)break;q+=clamp(k,.05,.7);if(q>9.)break;}sh=smoothstep(0.,1.,clamp(sh,0.,1.));
    float li=max(dot(n,su),0.);vec3 al=mix(vec3(.74,.40,.20),vec3(.93,.60,.33),n3(vec3(p.xz*1.7,2.)));al*=.93+.10*h1(floor(vec3(p.xz*210.,1.)));vec3 lit=al*(CA*1.9+vec3(.62,.16,.03))*pow(li,.75)*sh;vec3 amb=al*(CB*.20+vec3(.035,.02,.055))*(.55+.45*n.y);col=lit+amb;col+=CA*1.1*sh*pow(max(dot(reflect(d,n),su),0.),7.)*.35;
    /* Sparks of quartz and the sand that flies over the edges. */
    vec3 gi=floor(vec3(p.xz*52.,3.));col+=vec3(1.,.8,.5)*step(.985,h1(gi))*sh*li*near*1.6*(.5+.5*sin(T*2.+h1(gi+3.)*90.));
    float fog=1.-exp(-t*.030);col=mix(col,mix(hz*.85,sk,.35),fog);}
  /* The wind carries sand low above the ground; a press lifts it. */
  float wd=fb(vec3(s.x*2.2-T*.55,s.y*11.+s.x*1.5,T*.22)),low=smoothstep(.20,-.42,s.y);col+=(CA*.62+.10)*smoothstep(.52,.86,wd)*low*(.16+.55*PW);
  for(int i=0;i<4;i++)if(K[i].w>.5){vec2 q=s-K[i].xy;float k=K[i].z;q.x+=.0;float ds=fb(vec3(q*7.-vec2(k*2.2,k*1.1),k*2.+float(i)));float l=length(q-vec2(k*.16,k*.07));col=mix(col,CA*1.05+vec3(.22,.10,.04),smoothstep(.36,.82,ds+.28*exp(-l*l*40.))*exp(-l*l/(.012+.07*k))*(1.-k)*.9);}
  for(int k=Z;k<2;k++){float f=float(k);vec2 q=vec2(s.x-T*(.20+.09*f),s.y+.03*sin(s.x*5.+T+f*3.))*(13.+9.*f);vec2 c=floor(q),h=h2(c+f*8.);if(h.x>.86-.2*PW)col+=CA*exp(-dot(fract(q)-.5-.5*(h2(c+2.)-.5),fract(q)-.5-.5*(h2(c+2.)-.5))*420.)*(.35+.4*h.y)*smoothstep(.34,-.1,s.y);}
  col+=rp.x*.03*CA;col*=1.-.36*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*.60),1);}
