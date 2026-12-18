#version 300 es
// Fire exposure, highlight rolloff and shadow dither.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, glow0, glow1, glow2;
uniform bool bloomEnabled;
uniform float frame,grain;
float hash(vec2 p){
 vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
 a+=dot(a,a.yzx+19.19);
 return fract((a.x+a.y)*a.z);
}
void main(){
 vec3 c=texture(scene,uv).rgb*4.;
 if(bloomEnabled) c+=.3*texture(glow0,uv).rgb+.45*texture(glow1,uv).rgb+.65*texture(glow2,uv).rgb;
 vec2 v=(uv-.5)*vec2(1.1,1.);
 c*=1.-.42*smoothstep(.12,.62,dot(v,v)*1.6);
 c=max(c-.005,0.)*1.32;
 c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
 vec2 p=gl_FragCoord.xy+mod(frame,61.)*vec2(17.,29.);
 float n=hash(p);
 float shadow=1.-smoothstep(.045,.38,dot(c,vec3(.2126,.7152,.0722)));
 float grainField=mix(.65,1.25,hash(floor(p*.45)));
 color=vec4(c+(n-hash(p+71.3))*1.65/255.+(n-.5)*grain*grainField*shadow,1.);
}
