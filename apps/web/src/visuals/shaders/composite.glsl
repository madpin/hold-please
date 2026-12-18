#version 300 es // Filmic grade: restrained saturation, deep toe, gentle vignette and fine grain.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, glow0, glow1, glow2;
uniform bool bloomEnabled;
uniform float frame,grain,strike;
float hash(vec2 p){
 vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
 a+=dot(a,a.yzx+19.19);
 return fract((a.x+a.y)*a.z);
}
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
 // Per-pixel white noise: a structured or fractionally quantized hash beats against the CSS upscale into a dot grid.
 vec2 p=gl_FragCoord.xy+mod(frame,61.)*vec2(17.,29.);
 float n=hash(p);
 color=vec4(c+(n-hash(p+71.3))/255.+(n-.5)*grain*(1.4-dot(c,vec3(.2126,.7152,.0722))),1.);
}
