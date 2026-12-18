#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D room;
uniform vec2 reflectionOrigin;
uniform vec3 zenith, horizon;
uniform float time, power, strike;
float hash(vec2 p) {
  return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float orb(vec2 at, vec2 scale) {
  vec2 p=(uv-at)*scale;
  return exp(-dot(p,p));
}
void main() {
  vec2 cloud=uv*vec2(3.2,6.)+vec2(time*.013,0.);
  float clouds=.67*noise(cloud)+.33*noise(cloud*2.7+11.);
  vec3 sky=mix(horizon,zenith,smoothstep(0.,1.,uv.y))*(.60+.37*clouds);
  float trees=.21+.12*noise(vec2(uv.x*12.,17.))+.047*noise(vec2(uv.x*47.,9.));
  sky*=mix(.40,1.,smoothstep(trees-.045,trees+.04,uv.y));
  sky+=strike*vec3(.18,.24,.34)*(.40+.60*clouds)*smoothstep(.20,.75,uv.y);
  vec2 mirror=reflectionOrigin+(vec2(.47,.35)-uv)*vec2(.31,-.34);
  vec3 reflected=.46*texture(room,mirror).rgb
    +.27*texture(room,mirror+vec2(.026,.015)).rgb
    +.27*texture(room,mirror-vec2(.026,.015)).rgb;
  float bloom=orb(vec2(.30,.39),vec2(7.,10.))
    +.49*orb(vec2(.57,.60),vec2(13.,15.))
    +.32*orb(vec2(.46,.29),vec2(18.,19.));
  vec3 warm=vec3(1.,.39,.12)*power*(.22*bloom+.030*orb(vec2(.20,.40),vec2(2.,3.)));
  color=vec4((sky+warm)*.25+reflected*.43+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
