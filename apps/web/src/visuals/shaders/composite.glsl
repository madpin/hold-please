#version 300 es // Filmic grade: restrained saturation, deep toe, gentle vignette and fine grain.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, glow0, glow1, glow2;
uniform bool bloomEnabled;
uniform float frame,grain,strike;
float hash(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
 vec3 c=texture(scene,uv).rgb*4.;
 if(strike>0.){
   vec2 shift=(uv-.5)*.004*strike;
   c.r=texture(scene,uv+shift).r*4.;
   c.b=texture(scene,uv-shift).b*4.;
 }
 if(bloomEnabled) c+=.3*texture(glow0,uv).rgb+.45*texture(glow1,uv).rgb+.65*texture(glow2,uv).rgb;
 vec2 v=(uv-.5)*vec2(1.1,1.);
 c*=1.-.42*smoothstep(.12,.62,dot(v,v)*1.6);
 float l=dot(c,vec3(.2126,.7152,.0722));
 // Mids lose chroma; the single warm accent (lamps, embers) keeps it.
 float warm=smoothstep(.04,.3,(c.r-c.b)/(l+.05))*smoothstep(.35,.9,l);
 float mids=exp(-pow(log2(l+.002)+1.6,2.)*.18);
 c=mix(vec3(l),c,mix(.66,.92,warm)+.18*(1.-mids)*(1.-warm));
 c=max(c-.006,0.);
 c*=1.45;
 c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
 c*=mix(vec3(.985,1.,1.02),vec3(1.02,1.,.97),smoothstep(.2,.8,dot(c,vec3(.2126,.7152,.0722))));
 vec2 p=gl_FragCoord.xy+mod(frame,127.);
 color=vec4(c+(hash(p)-hash(p.yx+51.32))/255.+(hash(floor(p*.7))-.5)*grain*(1.4-dot(c,vec3(.2126,.7152,.0722))),1.);
}
