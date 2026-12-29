// Numbers that look random, clouds, cells and soft edges, for all scenes.
uniform float T;
#define Z min(0,int(T))
float h1(vec3 p){p=fract(p*.3183099+vec3(.71,.113,.419));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
vec2 h2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}
/* Whole again after an addition, or the card may count one corner in two ways and leave a step in the clouds. */
float w1(vec3 p){return h1(floor(p+.5));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(mix(w1(i),w1(i+vec3(1,0,0)),f.x),mix(w1(i+vec3(0,1,0)),w1(i+vec3(1,1,0)),f.x),f.y),mix(mix(w1(i+vec3(0,0,1)),w1(i+vec3(1,0,1)),f.x),mix(w1(i+vec3(0,1,1)),w1(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=Z;i<5;i++){s+=a*n3(p);p=p*2.03+vec3(3.1,1.7,5.3);a*=.5;}return s;}
/* Distance to the edge of a cell, its number. */
vec2 cells(vec2 p){vec2 n=floor(p),f=fract(p),mg,mr;float md=8.,id=0.;for(int q=Z;q<9;q++){vec2 g=vec2(q%3-1,q/3-1),o=h2(n+g),r=g+o-f;float d=dot(r,r);if(d<md){md=d;mr=r;mg=g;id=h2(n+g+7.).x;}}float e=8.;for(int q=Z;q<25;q++){vec2 g=mg+vec2(q%5-2,q/5-2),o=h2(n+g),r=g+o-f;if(dot(mr-r,mr-r)>1e-5)e=min(e,dot(.5*(mr+r),normalize(r-mr)));}return vec2(e,id);}
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float smax(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return max(a,b)+h*h*k*.25;}
float smin(float a,float b,float k){return -smax(-a,-b,k);}
