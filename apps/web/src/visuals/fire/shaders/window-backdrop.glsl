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
void main() {
  vec2 drift=vec2(time*.013,0.);
  vec2 cloud=uv*vec2(2.8,8.4)+drift;
  float folds=cloudBank(cloud+vec2(.65*noise(cloud*.47),1.2*noise(cloud*.62)));
  float band=smoothstep(.22,.77,folds+.12*sin(uv.y*17.+folds*3.));
  float horizonGlow=exp(-abs(uv.y-.44)*4.5);
  vec3 sky=mix(zenith*.44,horizon*vec3(.69,.78,.85),horizonGlow);
  sky*=mix(.48,1.36,band);
  sky+=strike*vec3(.23,.32,.49)*(.18+.82*band)*(.45+.55*horizonGlow);
  float farTrees=forest(uv,17.,.35,.105);
  sky=mix(sky,vec3(.041,.065,.089)+strike*.028,farTrees*.83);
  float closeTrees=forest(vec2(uv.x+.14,uv.y),8.,.14,.20);
  sky=mix(sky,vec3(.016,.029,.035),closeTrees);
  float roof=.253-.20*abs(uv.x-.70);
  float house=smoothstep(.43,.445,uv.x)*(1.-smoothstep(.93,.945,uv.x))
    *(1.-smoothstep(roof-.006,roof+.006,uv.y));
  sky=mix(sky,vec3(.024,.031,.038)+strike*.073*exp(-abs(uv.y-roof)*70.),house);
  vec2 bulb=(uv-vec2(.621,.177))*vec2(94.,128.);
  vec2 windowLight=(uv-vec2(.80,.189))*vec2(88.,107.);
  vec2 street=(uv-vec2(.28,.28))*vec2(74.,85.);
  sky+=vec3(.91,.42,.13)*(.56*exp(-dot(bulb,bulb))+.28*exp(-dot(windowLight,windowLight))
       +.55*exp(-dot(street,street))+.075*exp(-length(street)*.24));
  vec2 streak=vec2(uv.x*56.+uv.y*8.,uv.y*4.+time*1.8);
  sky+=.026*pow(noise(streak),5.)*(.6+strike);
  vec2 mirror=reflectionOrigin+(vec2(.47,.35)-uv)*vec2(.31,-.34);
  vec3 reflected=.46*texture(room,mirror).rgb
    +.27*texture(room,mirror+vec2(.026,.015)).rgb
    +.27*texture(room,mirror-vec2(.026,.015)).rgb;
  float grazing=.12+.34*pow(1.-uv.x,2.);
  vec3 reflectedFire=(texture(flameMap,mirror).rgb*.5+
       texture(flameMap,mirror+vec2(.012,.008)).rgb*.25+
       texture(flameMap,mirror-vec2(.012,.008)).rgb*.25);
  color=vec4(sky*.19+grazing*(reflected*.57+reflectedFire*.52)+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
