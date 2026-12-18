#version 300 es
// Charred split timber and coal clinker over a bank of embers.
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D lifecycle;
uniform vec2 lightPos, viewScale;
uniform float span, radius, seed, coal, mass;

float hash(vec2 p) {
    vec3 n=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
    n+=dot(n,n.yzx+19.19);
    return fract((n.x+n.y)*n.z);
}
float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
// Distance to a cellular fracture and the vector from the nearest plate's centre.
vec3 plates(vec2 p) {
    vec2 origin=floor(p), f=fract(p), near=vec2(0);
    float d1=8., d2=8.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
        vec2 cell=vec2(x,y);
        vec2 v=f-cell-.15-.7*vec2(hash(origin+cell),hash(origin+cell+53.4));
        float d=dot(v,v);
        if(d<d1){d2=d1;d1=d;near=v;}
        else d2=min(d,d2);
    }
    return vec3(near,sqrt(d2)-sqrt(d1));
}
vec3 embers(float temp){
    temp=clamp(temp,0.,1.);
    return vec3(2.85*pow(temp,1.8),.64*pow(temp,4.1),.065*pow(temp,7.));
}
vec4 timber(vec2 p, vec2 a, vec2 b, float r, float id, vec3 state) {
    vec2 axis=b-a;
    float len=length(axis);
    axis/=len;
    vec2 q=vec2(dot(p-a,axis),dot(p-a,vec2(-axis.y,axis.x)));
    if(abs(q.y)>r*1.35 || q.x < -r*.65 || q.x>len+r*.65) return vec4(0);
    float along=clamp(q.x/len,0.,1.);
    float bend=r*(.18*sin(along*4.+id)+.08*sin(along*7.+id));
    q.y-=bend;
    float bark=noise(vec2(q.x*23.+id,q.y*45.));
    float taper=r*(1.-along*.13+.11*noise(vec2(q.x*12.,id))+.07*(bark-.5));
    float endX=q.x-clamp(q.x,0.,len);
    float sdf=length(vec2(endX*2.9,q.y))-taper;
    float aa=max(fwidth(p.y),.0025);
    float alpha=1.-smoothstep(-aa,aa,sdf);
    if(alpha<=0.) return vec4(0);
    float sy=clamp(q.y/taper,-.999,.999);
    // Unwrap the grain around the cylinder so plates narrow at its silhouette.
    vec2 fibre=vec2(q.x,asin(sy)*r);
    fibre.y+=.012*sin(q.x*5.2+id)+.008*(noise(vec2(q.x*18.,id))-.5);
    vec2 mat=fibre*vec2(12.,61.)+id;
    vec2 knot=vec2(noise(mat*.54),noise(mat*.54+8.));
    vec3 tile=plates(mat+knot*.77);
    float seam=1.-smoothstep(.012,.17,tile.z);
    float grain=noise(fibre*vec2(36.,420.)+id);
    float groove=pow(noise(fibre*vec2(9.,180.)+id),3.);
    float rind=noise(mat*.44+id);
    float facing=clamp(.27+.6*sy+.24*sqrt(1.-sy*sy),.08,1.);
    float dust=state.b*smoothstep(.35,.8,rind)*(.22+.78*grain);
    vec3 wood=mix(vec3(.11,.055,.033),vec3(.042,.038,.038),state.g);
    wood*=facing*(.35+grain*1.35)*(1.-.73*groove);
    wood+=dust*vec3(.32,.23,.17)*facing;
    wood+=vec3(.31,.094,.024)*facing*facing*state.r*(.28+grain);
    float hot=state.r*clamp(.21+.85*rind+.26*sy,0.,1.15);
    wood+=embers(hot)*clamp(seam*1.45+pow(groove,2.)*.65,0.,1.);
    // The foreshortened cut face exposes end grain and deep radial checks.
    vec2 end=vec2((q.x-len)*2.9,q.y)/taper;
    float er=length(end);
    if(er<1.) {
        float a=atan(end.y,end.x);
        float rings=sin(er*48.+3.*noise(end*3.+id)+.85*sin(a*3.));
        float split=abs(sin(a*3.+1.9*sin(a*2.)+.5*noise(end*6.)));
        vec3 face=vec3(.095,.049,.03)*(.55+.27*rings+grain*.48);
        face+=embers(state.r*(.5+.45*rind))*(1.-smoothstep(.025,.16,split))*smoothstep(.15,.55,er);
        face+=dust*vec3(.18,.16,.13);
        wood=mix(wood,face,1.-smoothstep(.92,1.,er));
    }
    return vec4(wood*alpha,alpha);
}
void main() {
    vec2 p=(uv-lightPos)*viewScale/span;
    if(abs(p.x)>1.16 || p.y<-.57 || p.y>.38){color=vec4(0);return;}
    vec3 state=texture(lifecycle,p/vec2(2.32,.95)+vec2(.5,.6)).rgb;
    float edge=length((p-vec2(0.,-.19))*vec2(1.,4.1));
    float irregular=noise(p*19.+seed)*.10+noise(p*44.-seed)*.045;
    float bed=1.-smoothstep(.88,1.025,edge+irregular);
    vec3 bedColor=vec3(0);
    if(bed>.001){
        vec2 rocks=p*mix(vec2(24.,37.),vec2(11.,16.),coal)+seed;
        vec3 cell=plates(rocks+.43*vec2(noise(rocks*.7),noise(rocks*.8-9.)));
        float speck=noise(rocks*4.);
        float pit=1.-smoothstep(.035,.31,cell.z);
        float heat=state.r*(.49+.55*noise(rocks*.29)+.14*speck);
        float glint=clamp(.31-cell.y*.9+cell.x*.24,0.,1.);
        bedColor=embers(heat)*(.08+.94*pit)+vec3(.065,.046,.039)*glint*(.48+speck);
        bedColor+=vec3(.22,.19,.16)*state.b*glint*smoothstep(.31,.62,cell.z);
    }
    vec4 result=vec4(bedColor*bed,bed);
    if(coal<1.){
        float r=radius*(.68+.32*mass);
        for(int i=0;i<3;i++){
            vec2 a,b;
            if(i==0){a=vec2(-.83,-.12);b=vec2(.26,.061);}
            else if(i==1){a=vec2(-.26,.072);b=vec2(.88,-.14);}
            else {a=vec2(-.78,-.235);b=vec2(.46,-.135);}
            vec4 logLayer=timber(p,a,b,r*(i==2?1.:.77),seed+float(i)*7.19,state)*(1.-coal);
            result=logLayer+result*(1.-logLayer.a);
        }
    }
    color=vec4(result.rgb*.25,result.a);
}
