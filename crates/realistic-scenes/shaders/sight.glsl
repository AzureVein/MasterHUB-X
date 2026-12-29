// The part of the scene that is drawn, its two colors, the strength, the beat of music and the presses.
out vec4 O;uniform vec2 R;uniform vec4 VW;uniform vec3 CA,CB;uniform float PW,BE,MO;uniform vec4 K[4];
vec2 board(){return VW.xy+(gl_FragCoord.xy/R-.5)*vec2(R.x/R.y,1.)*VW.z;}
vec3 tone(vec3 c){c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(.4545));}
vec2 ripple(vec2 s){vec2 o=vec2(0);for(int i=0;i<4;i++)if(K[i].w>.5){vec2 d=s-K[i].xy;float l=length(d),w=l-K[i].z*1.15;o+=d/(l+.02)*sin(w*46.)*exp(-w*w*90.)*(1.-K[i].z);}return o;}
