/* Gas: P 0 moves it and lifts what is hot, 1-3 keep it from being squeezed, 4 burns it. */
out vec4 O;uniform int P;uniform sampler2D V,D,Q;uniform vec2 S;uniform float DT,H;uniform vec4 K[4];const vec2 W=vec2(2.7,2.);
float cu(vec2 u,vec2 e){return texture(V,u+vec2(e.x,0)).y-texture(V,u-vec2(e.x,0)).y-texture(V,u+vec2(0,e.y)).x+texture(V,u-vec2(0,e.y)).x;}
void main(){vec2 u=gl_FragCoord.xy/S,e=1./S,x=(u-vec2(.5,0))*W;
  if(P==0){vec2 v=texture(V,u).xy;v=texture(V,u-DT*v/W).xy;float c=texture(D,u).x;float w=cu(u,e);vec2 g=vec2(abs(cu(u+vec2(e.x,0),e))-abs(cu(u-vec2(e.x,0),e)),abs(cu(u+vec2(0,e.y),e))-abs(cu(u-vec2(0,e.y),e)));g/=length(g)+1e-4;
    v+=DT*(vec2(0,7.5*c)+5.*vec2(g.y,-g.x)*w);vec2 n=vec2(n3(vec3(x*vec2(4.6,2.8)-vec2(0,T*2.6),T*1.1)),n3(vec3(x*vec2(4.6,2.8)-vec2(9.,T*2.6),T*1.1+5.)))-.5;v+=DT*n*vec2(24.,8.)*smoothstep(0.,.3,c+.1);v.x-=DT*x.x*.9*smoothstep(1.3,.1,x.y);
    for(int i=0;i<4;i++)if(K[i].w>.5){vec2 q=x-K[i].xy;float k=exp(-dot(q,q)*14.)*smoothstep(.35,0.,K[i].z);v+=DT*k*(q*90.+vec2(0,26.));}
    float g0=smoothstep(0.,.12,c);v=mix(v,vec2(-x.x*.25,.85),clamp(DT*mix(5.,.5,g0),0.,1.));v*=smoothstep(0.,.05,u.x)*smoothstep(1.,.95,u.x);if(u.y<e.y*1.5)v.y=max(v.y,0.);O=vec4(v,0,1);}
  else if(P==1)O=vec4(.5*(texture(V,u+vec2(e.x,0)).x-texture(V,u-vec2(e.x,0)).x+texture(V,u+vec2(0,e.y)).y-texture(V,u-vec2(0,e.y)).y));
  else if(P==2)O=vec4((texture(Q,u+vec2(e.x,0)).x+texture(Q,u-vec2(e.x,0)).x+texture(Q,u+vec2(0,e.y)).x+texture(Q,u-vec2(0,e.y)).x-texture(D,u).x)*.25)*(u.y>1.-e.y?0.:1.);
  else if(P==3)O=vec4(texture(V,u).xy-.5*vec2(texture(Q,u+vec2(e.x,0)).x-texture(Q,u-vec2(e.x,0)).x,texture(Q,u+vec2(0,e.y)).x-texture(Q,u-vec2(0,e.y)).x),0,1);
  else{vec2 v=texture(V,u).xy;vec4 o=texture(D,u-DT*v/W);float c=o.x-DT*(.62+2.6*pow(n3(vec3(x*vec2(8.,2.6)-vec2(0,T*2.4),T*.7)),1.5)+.5*smoothstep(.2,1.,abs(x.x))+.7*smoothstep(.8,1.4,x.y))/H;
    float yb=.27+.24*exp(-x.x*x.x*3.2)+.06*sin(x.x*7.+1.),b=1.-smoothstep(.02,.075,abs(x.y-yb));float en=1.-smoothstep(.55,.98,abs(x.x));float p=smoothstep(.40,.60,n3(vec3(x.x*3.6+4.,T*.85,1.))*.5+n3(vec3(x.x*9.,T*2.,5.))*.5+.1*en);float s=b*en*p*(.8+.35*n3(vec3(x.x*14.,T*5.,2.)));
    for(int i=0;i<4;i++)if(K[i].w>.5){vec2 q=x-K[i].xy;s=max(s,exp(-dot(q,q)*22.)*smoothstep(.3,.05,K[i].z)*1.2);}
    O=vec4(max(max(c,0.),s),0,0,1);}}
