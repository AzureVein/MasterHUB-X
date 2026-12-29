uniform sampler2D A,B,C;uniform vec4 ME[6];
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02);}
vec2 U(vec2 s){return clamp(s/vec2(1.5714,1.)+.5,.002,.998);}
vec3 warm(vec3 c){float w=clamp((c.r-c.b*1.05)*3.,0.,1.);float l=dot(c,vec3(.5,.4,.1));return mix(c*(CB*.55+.14),CA*vec3(1.05,1.25,1.5)*l*1.25,w);}
vec3 sharp(vec2 s){vec3 c=warm(dec(texture(B,U(s)).rgb))*1.0;for(int k=Z;k<3;k++){float z=float(k);vec2 p=s*(22.-5.*z)+vec2(.4*sin(T*.5+z)-T*.2,T*(1.5+.3*z)),g=floor(p),h=h2(g+z*13.);c+=step(.55,h.x)*smoothstep(.09,.02,length(fract(p)-.2-.6*h))*vec3(.28,.34,.45)*(.5+.25*z);}return c;}
vec3 soft(vec2 s){vec3 c=warm(dec(texture(C,U(s)).rgb));for(int k=Z;k<2;k++){float z=float(k);vec2 p=s*(9.-3.*z)+vec2(.3*sin(T*.5+z)-T*.1,T*(.65+.15*z)),g=floor(p),h=h2(g+z*13.);c+=step(.45,h.x)*smoothstep(.20,.10,length(fract(p)-.3-.4*h))*vec3(.05,.065,.09);}return c;}
float melt(vec2 s,vec4 f){float m=0.;for(int i=0;i<6;i++)if(ME[i].z>.001){float d=length(s-ME[i].xy)/ME[i].z;d+=.30*(f.x-.25)+.22*(n3(vec3(s*24.,float(i)))-.5);m=max(m,smoothstep(1.02,.82,d));
    /* Drops run down from the wet place. */
    for(int j=0;j<3;j++){float q=float(j),go=max(ME[i].w-.5-.55*q,0.),ln=min(.10*go*go+.05*go,.55),x=ME[i].x+(q-1.)*.075+.008*sin(s.y*31.+q*4.);float fade=smoothstep(8.5,5.5,ME[i].w);float y0=ME[i].y-.07;float w=.0085*fade*step(.01,go);float tr=smoothstep(w,w*.55,abs(s.x-x))*step(s.y,y0)*smoothstep(-.004,.004,s.y-(y0-ln));if(w>0.)m=max(m,tr*.92);}}return m;}
void main(){vec2 s=board();vec2 e=vec2(1./1056.,0.),eu=vec2(0.,1./672.),uv=U(s);vec4 f=texture(A,uv);vec2 g=vec2(texture(A,uv+e).x-texture(A,uv-e).x,texture(A,uv+eu).x-texture(A,uv-eu).x);float m=melt(s,f);vec2 gm=vec2(melt(s+vec2(.004,0),f)-m,melt(s+vec2(0,.004),f)-m);
  /* Clear, wet glass. */
  vec2 wo=gm*.10+.0022*vec2(n3(vec3(s*17.,T*.1))-.5,n3(vec3(s*17.+5.,T*.1))-.5);vec3 clear=sharp(s+wo)*1.1;
  float dr=0.;vec3 dc=vec3(0);{vec2 p=s*34.,i=floor(p),h=h2(i),d=(fract(p)-.28-.44*h)/(.10+.16*h.y);float l=length(d);if(h.x>.45&&l<1.){dr=smoothstep(1.,.85,l);dc=sharp(s-d*.05*(1.+l*l))*1.05+vec3(.35,.42,.5)*smoothstep(.45,.0,length(d-vec2(-.35,.42)))*.8;dc*=.65+.5*smoothstep(-1.,1.,-d.y);}}clear=mix(clear,dc,dr*smoothstep(.55,.95,m)*.9);
  /* Ice: what is behind it spreads in it, its edges catch the light. */
  vec3 b=soft(s+g*.05),bl=soft(s*.8+vec2(.05,0.));vec3 n=normalize(vec3(-g*3.2,1.));float ri=f.x,th=.42+.42*f.z+.25*smoothstep(.25,.8,length(s*vec2(.8,1.05)));vec3 am=CB*.055+vec3(.010,.016,.030);
  vec3 ice=b*(1.0-.30*th)+am*(.35+.9*th)+am*(9.*ri*ri+2.2*ri)*(.75+.5*n.y)+CA*(.03+bl.r*1.1)*ri*(.35+max(dot(n,normalize(vec3(.5,-.55,.4))),0.))*1.1+am*f.y*.9;
  float tw=pow(max(sin(T*.8+h2(floor(uv*vec2(528.,336.))).x*60.),0.),14.)*step(.42,f.y+ri*.4);ice+=tw*(CB*.7+.45)*(.6+.8*BE);
  vec3 col=mix(ice,clear,m);col+=(CB*.12+.05)*smoothstep(.004,.03,length(gm))*(1.-m)*.9;
  col*=1.-.32*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*1.05),1);}
