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
    if(abs(q.y)>r*1.35 || q.x < -r*.8 || q.x>len+r*.8) return vec4(0);
    float along=clamp(q.x/len,0.,1.);
    float bend=r*(.18*sin(along*4.+id)+.08*sin(along*7.+id));
    q.y-=bend;
    float bark=noise(vec2(q.x*23.+id,q.y*45.));
    float splitProfile=.19*noise(vec2(q.x*4.,id))+.09*bark+.027*noise(q*133.);
    float taper=r*(.81-along*.17+splitProfile);
    float endX=q.x-clamp(q.x,0.,len);
    float sdf=length(vec2(endX*1.65,q.y))-taper;
    float aa=max(fwidth(p.y),.0025);
    float alpha=1.-smoothstep(-aa,aa,sdf);
    if(alpha<=0.) return vec4(0);
    float sy=clamp(q.y/taper,-.999,.999);
    // Unwrap the grain around the cylinder so plates narrow at its silhouette.
    vec2 fibre=vec2(q.x,asin(sy)*r);
    fibre.y+=.012*sin(q.x*5.2+id)+.008*(noise(vec2(q.x*18.,id))-.5);
    vec2 mat=fibre*vec2(7.,32.)+id;
    vec2 warp=vec2(noise(mat*.54),noise(mat*.54+8.));
    vec3 plate=plates(mat+warp*1.6+.23*vec2(noise(mat*2.7),noise(mat*3.+9.)));
    vec2 strands=fibre*vec2(5.,68.)+id+warp*.45;
    float grain=noise(strands);
    float woody=noise(mat*.56+id);
    float lift=(noise(strands+vec2(0.,.20))-grain)*2.1;
    float normalY=clamp(sy+lift+.18*plate.y,-.99,.99);
    float roundness=sqrt(1.-normalY*normalY);
    float key=max(0.,normalY*.89+roundness*.36);
    vec2 pores=fibre*vec2(34.,191.)+id;
    pores.y+=3.8*noise(fibre*vec2(6.,26.)+id)+.95*noise(pores*.48);
    float sliver=noise(pores);
    float splinter=noise(pores*vec2(2.8,1.9)+vec2(.5,grain));
    float material=noise(fibre*vec2(5.,29.)+warp*2.+id);
    float charred=smoothstep(.22,.69,material+.32*state.g+.20*sliver);
    float groove=smoothstep(.24,.80,sliver+.24*(splinter-.5));
    float charPlate=smoothstep(.005,.15,plate.z+.085*(splinter-.5));
    vec3 splitWood=vec3(.30,.135,.048)*(.37+.69*groove+.23*splinter);
    vec3 charBark=vec3(.077,.071,.061)*(.58+.42*groove+.32*charPlate);
    vec3 wood=mix(splitWood,charBark,charred);
    wood+=vec3(.24,.21,.17)*state.b*smoothstep(.48,.86,woody+.26*sliver)*groove;
    float relief=clamp(key+.34*(sliver-.5)+.23*(splinter-.5),0.,1.);
    wood*=vec3(.48,.51,.58)+vec3(3.2,1.85,.94)*relief*(.37+.63*state.r);
    wood*=mix(.48,1.,charPlate)*(.57+.43*groove);
    float edgeLight=pow(max(0.,normalY),3.)*smoothstep(.38,.75,sliver);
    wood+=vec3(.13,.070,.034)*edgeLight*state.r;
    float under=pow(max(0.,-normalY),1.6)*state.r;
    wood+=vec3(.23,.059,.009)*under*(.27+.73*noise(mat*.58));
    float breach=smoothstep(.52,.87,noise(mat*.58)+.18*sliver);
    float hot=state.r*(.64+.44*breach);
    float opened=(1.-charPlate)*smoothstep(.24,.70,sliver+.2*grain);
    wood*=.55+.45*noise(fibre*vec2(4.,14.)+id);
    wood+=embers(hot)*breach*(opened*.48+.012*groove*groove);
    // A chipped outer rind frames the oblique split end and its radial checks.
    vec2 end=vec2((q.x-len)*1.65,q.y)/taper;
    float er=length(end);
    if(er<1.) {
        vec2 centre=end+vec2(.17,.24);
        float angle=atan(centre.y,centre.x);
        float eroded=length(centre)+.11*noise(end*3.+id)+.037*noise(end*8.);
        float growth=.5+.5*sin(eroded*27.+.84*sin(angle*2.7));
        float check=abs(sin(angle*2.65+1.25*sin(angle*1.4)+.48*noise(end*5.)));
        vec3 face=vec3(.15,.089,.057)*(.60+.25*growth+.32*noise(end*9.+id));
        face*=.57+.85*smoothstep(-1.,1.,end.y);
        face*=mix(1.,.28,(1.-smoothstep(.02,.12,check))*smoothstep(.21,.62,eroded));
        face+=state.r*vec3(.18,.06,.014)*smoothstep(.22,.88,end.y-.31*end.x);
        wood=mix(wood,face,1.-smoothstep(.81,.98,er+.075*noise(end*8.)));
    }
    return vec4(wood*alpha,alpha);
}
// Cellular crust and luminous interstices on the coal mound.
vec4 coalBank(vec2 p,vec3 state){
    vec2 bedSpace=vec2(p.x,(p.y+.15)*3.9);
    float mound=1.-length(bedSpace);
    if(mound<-.15) return vec4(0.);
    vec2 cells=p*vec2(13.,20.)+seed;
    float coarse=noise(cells*.55), grit=noise(cells*3.7);
    cells+=vec2(noise(cells*.62+6.),coarse)*1.3;
    vec3 plate=plates(cells+.15*grit);
    float boundary=mound+.11*(coarse-.5)+.095*(plate.z-.35);
    float alpha=smoothstep(-.012,.045,boundary);
    float height=smoothstep(.008,.33,plate.z);
    float rim=exp(-plate.z*(9.+7.*coarse));
    float faceLight=clamp(.48+.84*plate.y-.45*plate.x+.32*(grit-.5),0.,1.);
    float dust=state.b*smoothstep(.32,.68,coarse+.45*plate.y);
    vec3 shell=mix(vec3(.021,.017,.016),vec3(.17,.155,.14),dust);
    shell*=height*(.35+faceLight)*(.56+.9*grit);
    float hollow=noise(cells*.28+11.);
    float radiant=sqrt(state.r)*clamp(.67+.42*hollow+.24*coarse,0.,1.12);
    float chips=smoothstep(.54,.89,grit+.18*plate.y)*smoothstep(.45,.72,hollow);
    float exposed=(rim*(.42+.75*coarse)+.65*chips+.34*smoothstep(.42,.78,grit*.52+coarse*.51+.22*plate.y))*smoothstep(.015,.23,boundary);
    vec3 glow=embers(radiant)*exposed;
    shell+=vec3(.12,.038,.007)*state.r*faceLight*(.3+.7*coarse);
    return vec4((shell+glow)*alpha,alpha);
}
void main() {
    vec2 p=(uv-lightPos)*viewScale/span;
    if(abs(p.x)>1.16 || p.y<-.66 || p.y>.45){color=vec4(0);return;}
    vec3 state=texture(lifecycle,p/vec2(2.32,.95)+vec2(.5,.6)).rgb;
    vec4 result=coalBank(p,state);
    if(coal<1.){
        float r=radius*(.18+.82*sqrt(mass));
        for(int i=0;i<3;i++){
            vec2 a,b;
            if(i==0){a=vec2(-.83,-.12);b=vec2(.22,.115);}
            else if(i==1){a=vec2(-.21,-.205);b=vec2(.84,.018);}
            else {a=vec2(-.87,-.065);b=vec2(.51,-.272);}
            vec4 logLayer=timber(p,a,b,r*(i==2?1.24:.85),seed+float(i)*7.19,state)*(1.-coal);
            vec2 axis=b-a;
            float reach=clamp(dot(p-a,axis)/dot(axis,axis),0.,1.);
            vec2 shadow=p-a-axis*reach-vec2(.014,-.044);
            result.rgb*=1.-.53*exp(-dot(shadow,shadow)/(r*r*1.8));
            result=logLayer+result*(1.-logLayer.a);
        }
    }
    color=vec4(result.rgb*.25,result.a);
}
