uniform sampler2D A,B,C;uniform vec4 SU;
vec3 dec(vec3 v){v*=v;return v/max(1.02-v,.02);}
const float RE=1.,DE=1.115;
/* Land, clouds, towns on a turning ball. */
vec3 earth(vec3 P,vec3 N,vec3 V,vec3 sd,float dist){float sp=T*.0045;mat2 m=mat2(cos(sp),sin(sp),-sin(sp),cos(sp));vec3 p=N;p.yz=m*p.yz;p=p*1.25+vec3(6.3,2.7,4.4);
  float c=fb(p*3.1)+.35*(fb(p*11.)-.5);float land=smoothstep(.445,.47,c);float rel=fb(p*26.);vec3 w=p+.10*vec3(fb(p*5.),fb(p*5.+4.),fb(p*5.+8.));float cl=fb(w*7.5+vec3(T*.004,0.,0.));cl=smoothstep(.42,.68,cl+.30*(fb(w*30.)-.5));
  float nl=dot(N,sd),day=smoothstep(-.03,.16,nl);vec3 mo=normalize(vec3(-.55,.70,-.35));float ml=max(dot(N,mo),0.);
  vec3 sea=vec3(.004,.016,.040)+CB*.008,gr=mix(vec3(.030,.050,.030),vec3(.095,.080,.050),rel);vec3 s=mix(sea,gr,land);
  vec3 night=s*(.35+1.3*ml)*vec3(.55,.75,1.1)*1.6;float hs=pow(max(dot(reflect(-mo,N),V),0.),18.)*(1.-land);night+=CB*hs*.16;
  /* Towns and the roads between them. */
  float den=smoothstep(.36,.62,fb(p*15.+7.));vec3 q=p*150.,i=floor(q);float h=h1(i);float tw=step(.66,h)*smoothstep(.42,.05,length(fract(q)-.5))*den*den;vec3 wp=p+.030*vec3(fb(p*40.),fb(p*40.+3.),fb(p*40.+6.));float ro_=1.-abs(2.*n3(wp*55.)-1.);float road=pow(ro_,18.)*den*.30;float blob=pow(n3(p*46.+3.),5.)*den*3.2;night+=vec3(1.,.62,.26)*land*(tw*3.0+road*1.3+blob*1.6)*(1.-.75*cl)*1.5*(1.-day);
  night=mix(night,vec3(.17,.25,.38)*(.18+1.05*ml),cl*.80);
  /* Storm far away: clouds light up from inside. */
  vec3 st=floor(p*5.);float f=step(.93,h1(vec3(st.xy,floor(T*3.1))))*pow(n3(vec3(T*21.,1.,2.)),2.);night+=vec3(.5,.6,1.)*f*cl*smoothstep(.5,.0,length(fract(p*5.)-.5))*1.6;
  vec3 dy=mix(mix(vec3(.02,.09,.20),gr*2.2,land),vec3(.85),cl)*(.15+1.4*max(nl,0.))*mix(vec3(1.,.55,.28),vec3(1.),smoothstep(.02,.28,nl))*2.2;vec3 c3=mix(night,dy,day);
  return c3;}
void main(){vec2 s=board(),uv=s/vec2(1.5714,1.)+.5;float ri=SU.x;vec3 f=normalize(vec3(-.075,.0,1.)),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r);vec2 sw=ripple(s);vec3 rd=normalize(f*.92+r*(s.x+sw.x*.004)+u*(s.y+sw.y*.004));
  vec3 sd=normalize(vec3(.300,.228+.085*ri,1.));vec3 C0=DE*normalize(vec3(.10,-.90,.78));
  float a0=dot(rd,C0),h=DE*DE-a0*a0;vec3 sp3=(f*.92);vec2 sun=vec2(dot(sd,r),dot(sd,u))/dot(sd,f)*.92;float sl=length(s-sun);vec3 sw3=mix(CA,vec3(1.,.97,.90),.55);
  vec3 col=vec3(0);float rmin=sqrt(max(h,0.)),vis=smoothstep(-.004,.006,sqrt(max(DE*DE-pow(dot(sd,C0),2.),0.))-RE);float near=exp(-pow(max(0.,length(s-vec2(sun.x,s.y*.6+sun.y*.4))),2.)*7.);
  float ex=.35+1.0*ri;
  if(h<RE*RE&&a0>0.){float t=a0-sqrt(RE*RE-h);vec3 P=rd*t,N=normalize(P-C0);float fr=1.-max(dot(N,-rd),0.);col=earth(P,N,-rd,sd,t);float az=pow(fr,4.6);col=mix(col,(CB*.40*(.4+.9*near)+CA*near*.30*ri)*ex*1.4,az*.85);col+=CB*pow(fr,14.)*1.4*ex*(.35+1.5*near);}
  else{float al=(rmin-RE);for(int k=Z;k<2;k++){vec3 q=rd*(k==0?70.:140.),i=floor(q);float x=h1(i+float(k)*17.);vec3 e=fract(q)-.5-.3*(vec3(x,fract(x*7.),fract(x*13.))-.5);col+=step(.955,x)*smoothstep(.17,.0,length(e))*mix(vec3(.7,.8,1.),vec3(1.,.85,.7),fract(x*91.))*(k==0?1.1:.5)*(1.-.75*ri);}
    float mw=exp(-pow(dot(rd,normalize(vec3(.62,-.75,.35)))-.18,2.)*26.);col+=vec3(.05,.055,.085)*mw*pow(fb(rd*7.),1.5)*1.8;
    col+=CB*(exp(-al*62.)*1.5+exp(-al*17.)*.20)*ex*(.32+1.8*near);col+=vec3(1.,.95,.85)*exp(-al*150.)*near*2.2*ex;col+=CA*exp(-al*38.)*near*1.1*ex;col+=vec3(.10,.55,.30)*exp(-pow((al-.031)/.0055,2.))*.20*(1.-.6*ri);
    col+=sw3*smoothstep(.021,.014,sl)*vis*26.;}
  /* Window: thin mirror image of the screens, dust on the glass in the sun. */
  col+=vec3(.55,.8,1.)*.010*smoothstep(-.1,-.35,s.y);
  vec4 c=texture(C,uv);vec3 a=dec(texture(A,uv).rgb),b=texture(B,uv).rgb;b*=b;float bl=1.;if(c.y>.3){if(uv.y<.062)bl=.35+1.1*step(.42,n3(vec3(floor(uv.x*34.),1.,T*.8)));else{float w=fract(uv.x*1.35-T*.13)-.5;bl=.42+1.3*exp(-w*w*30.)+.10*sin(uv.y*900.+T*3.);}}
  float gl=(.10+1.25*pow(ri,1.6))*vis;vec3 in_=a.r*(CB*.75+vec3(.05,.08,.12))*(.42+.55*ri+.25*BE)+a.g*mix(CA,vec3(1.),.25)*2.3*gl+a.b*mix(mix(vec3(.75,.88,1.),CB,.25),CB*.8+vec3(.02,.10,.10),c.y*step(.062,uv.y))*(.40+.10*PW)*bl;in_*=b*2.0;
  float al=smoothstep(.02,.98,c.x);col=mix(col,in_/max(c.x,.3),al);
  /* Glare of the sun runs over the frames and the silhouette. */
  vec2 d=s-sun;float an=atan(d.y,d.x);float ray=.55+.45*sin(an*6.+.7)*sin(an*11.+T*.05);vec3 fl=sw3*(.055/(sl*sl*26.+.055)*.95+.20*exp(-sl*3.6)*(.6+.6*ray)+.35*exp(-abs(d.y)*70.)*exp(-abs(d.x)*3.4));fl+=mix(CA,CB,.5)*.16*smoothstep(.030,.024,abs(length(s-sun*-.55)-.075))+CA*.10*smoothstep(.055,.040,length(s-sun*-.95))+CB*.12*smoothstep(.032,.020,length(s-sun*-.25));col+=fl*gl*1.25*(1.-.35*al);
  /* Bits of dust float in the room. */
  for(int k=Z;k<2;k++){float z=float(k);vec2 p=s*(9.-3.*z)+vec2(T*.05+z,.3*sin(T*.13+z*2.)),g=floor(p),q=h2(g+z*13.);col+=step(.72,q.x)*smoothstep(.030,.008,length(fract(p)-.2-.6*q))*(CB*.10+sw3*gl*.5)*(.5+.5*sin(T*.7+q.y*40.));}
  col*=1.-.38*smoothstep(.5,1.05,length(s*vec2(.85,1.)));O=vec4(tone(col*1.12),1);}
