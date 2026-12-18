#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D room, flameMap;
uniform vec2 reflectionOrigin;
uniform vec3 zenith, horizon;
uniform float time, strike;
float hash(vec2 p) {
  return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float cloudBank(vec2 p) {
  float n=.54*noise(p);
  p=mat2(1.62,-.91,.91,1.62)*p+13.;
  n+=.29*noise(p);
  return n+.17*noise(p*2.15+4.);
}
float forest(vec2 p,float count,float base,float height) {
  float lane=p.x*count, crown=-1.;
  for(int j=-1;j<=1;j++){
    float id=floor(lane)+float(j);
    float h=height*(.45+.55*hash(vec2(id,3.)));
    float dx=abs(lane-id-.2-.6*hash(vec2(id,8.)));
    float branches=.018*noise(vec2(p.y*83.,id));
    crown=max(crown,base+h*(1.-dx*1.65)+branches);
  }
  return 1.-smoothstep(crown-.009,crown+.009,p.y);
}
float bokeh(vec2 center, float radius) {
  float r=length((uv-center)*vec2(.65,1.))/radius;
  return .62*(1.-smoothstep(.48,1.30,r))+.38*exp(-r*r*.32);
}
void main() {
  vec2 drift=vec2(time*.013,0.);
  vec2 cloud=uv*vec2(2.8,8.4)+drift;
  float folds=cloudBank(cloud+vec2(.65*noise(cloud*.47),1.2*noise(cloud*.62)));
  float band=smoothstep(.22,.77,folds+.12*sin(uv.y*17.+folds*3.));
  float horizonGlow=exp(-abs(uv.y-.36)*6.2);
  float flashSide=.28+.72*smoothstep(.15,.95,uv.x*.82+uv.y*.42);
  vec3 sky=mix(zenith*.44,horizon*vec3(.69,.78,.85),horizonGlow);
  sky*=mix(.48,1.36,band);
  sky+=strike*flashSide*vec3(.35,.47,.68)*(.22+.78*band)*(.45+.55*horizonGlow);
  float ridge=.32+.044*noise(vec2(uv.x*4.,8.));
  sky=mix(sky,vec3(.095,.125,.153)+strike*.059*flashSide,
          .73*(1.-smoothstep(ridge-.034,ridge+.034,uv.y)));
  float crowns=forest(uv,16.,.28,.15);
  sky=mix(sky,vec3(.038,.062,.074)+strike*flashSide*.044,crowns*.86);
  vec3 village=vec3(1.,.51,.22)*(bokeh(vec2(.20,.29),.010)*.51+
          bokeh(vec2(.32,.288),.006)*.29+bokeh(vec2(.59,.314),.008)*.35);
  village+=vec3(.49,.67,.78)*bokeh(vec2(.42,.302),.007)*.20;
  sky+=village;
  float branches=forest(vec2(uv.x+.14,uv.y),7.,.07,.20);
  sky=mix(sky,vec3(.015,.028,.033),branches*.91);
  float eave=.13+.34*uv.x-.52*abs(uv.x-.80);
  float chimney=min(smoothstep(.73,.741,uv.x),1.-smoothstep(.773,.783,uv.x))
               *(1.-smoothstep(.443,.453,uv.y));
  float roof=max(chimney,1.-smoothstep(eave-.006,eave+.006,uv.y));
  float tin=exp(-abs(uv.y-eave+.010)*85.)*(.42+.58*flashSide);
  sky=mix(sky,vec3(.018,.030,.043)+(.044+.14*strike)*tin,roof);
  sky+=vec3(.87,.41,.13)*bokeh(vec2(.86,.185),.013)*.34;
  vec2 streak=vec2(uv.x*56.+uv.y*8.,uv.y*4.+time*1.8);
  sky+=.026*pow(noise(streak),5.)*(.6+strike);
  vec2 mirror=reflectionOrigin+(vec2(.32,.39)-uv)*vec2(.31,-.34);
  vec3 reflected=.46*texture(room,mirror).rgb
    +.27*texture(room,mirror+vec2(.026,.015)).rgb
    +.27*texture(room,mirror-vec2(.026,.015)).rgb;
  float grazing=.050+.17*pow(1.-uv.x,2.);
  vec3 reflectedFire=(texture(flameMap,mirror).rgb*.5+
       texture(flameMap,mirror+vec2(.012,.008)).rgb*.25+
       texture(flameMap,mirror-vec2(.012,.008)).rgb*.25);
  color=vec4(sky*.19+grazing*(reflected*.57+reflectedFire*.52)+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
