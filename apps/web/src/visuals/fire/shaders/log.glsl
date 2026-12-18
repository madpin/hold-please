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
    float twist=.21*sin(q.x*4.+id)+.12*sin(q.x*7.7+id);
    vec2 rind=vec2(q.x*6.8,(asin(sy)+twist)*2.9)+vec2(id,-id*.41);
    rind.y+=.36*noise(vec2(q.x*13.+id,sy*3.));
    vec2 fault=vec2(noise(rind*.59),noise(rind*.63+17.));
    vec3 plate=plates(rind+fault*1.35);
    float knots=noise(rind*.53+8.1);
    float ridges=noise(vec2(rind.x*.83,rind.y*3.1)+fault*2.);
    float grit=noise(rind*vec2(4.4,6.2));
    vec2 fibers=rind*vec2(4.1,9.7)+vec2(3.2*knots,2.4*grit);
    float pits=noise(fibers*2.7+fault);
    float cleft=abs(noise(fibers)-.48);
    float splinters=smoothstep(.018,.19,cleft+.042*(pits-.5));
    float crack=1.-smoothstep(.007,.11,plate.z+.058*(grit-.5));
    float normalY=clamp(sy+.32*plate.y+.17*(ridges-.5),-.98,.98);
    float front=sqrt(1.-normalY*normalY);
    float key=clamp(.19+.69*normalY+.35*front-.44*plate.x,0.,1.);
    float peeled=smoothstep(.57,.84,knots+.16*plate.y+.13*grit-.18*state.g);
    float dust=state.b*smoothstep(.34,.80,knots+.26*grit);
    vec3 charcoal=mix(vec3(.028,.024,.021),vec3(.106,.098,.090),.48*ridges+.52*grit);
    vec3 sapwood=mix(vec3(.16,.092,.057),vec3(.29,.176,.088),noise(vec2(id,3.)));
    vec3 wood=mix(charcoal,sapwood,peeled);
    wood=mix(wood,vec3(.255,.239,.21)*(.72+.48*pits),dust*.78);
    wood*=vec3(.53,.56,.63)+state.r*key*vec3(2.94,1.35,.59);
    wood*=(1.-.65*crack)*(.28+.72*splinters)*(.62+.67*pits);
    float rim=pow(max(0.,normalY),4.)*(.25+.75*grit);
    wood+=vec3(.17,.064,.017)*state.r*rim;
    float under=pow(max(0.,-normalY),1.6)*(.32+.68*knots);
    wood+=state.r*vec3(.26,.061,.012)*under;
    float breach=smoothstep(.53,.87,noise(rind*1.63+21.)+.17*pits);
    wood+=embers(state.r*(.75+.27*knots))*crack*breach*(.15+.45*under);
    // A chipped outer rind frames the oblique split end and its radial checks.
    vec2 end=vec2((q.x-len)*1.65,q.y)/taper;
    float er=length(end);
    if(er<1.) {
        vec2 centre=end+vec2(.17,.24);
        float angle=atan(centre.y,centre.x);
        float eroded=length(centre)+.11*noise(end*3.+id)+.037*noise(end*8.);
        float growth=.5+.5*sin(eroded*27.+.84*sin(angle*2.7));
        float check=abs(sin(angle*2.65+1.25*sin(angle*1.4)+.48*noise(end*5.)));
        vec3 face=mix(vec3(.09,.058,.040),vec3(.22,.129,.072),growth)*(.59+.55*noise(end*9.+id));
        face*=.57+.85*smoothstep(-1.,1.,end.y);
        face*=mix(1.,.28,(1.-smoothstep(.02,.12,check))*smoothstep(.21,.62,eroded));
        face+=state.r*vec3(.18,.06,.014)*smoothstep(.22,.88,end.y-.31*end.x);
        wood=mix(wood,face,1.-smoothstep(.81,.98,er+.075*noise(end*8.)));
    }
    return vec4(wood*alpha,alpha);
}
// Cellular crust and luminous interstices on the coal mound.
vec4 coalBank(vec2 p,vec3 state){
    vec2 bedSpace=vec2(p.x*.97,(p.y+.255)*3.48);
    float mound=1.-length(bedSpace);
    if(mound<-.15) return vec4(0.);
    vec2 cells=p*vec2(17.,21.)+seed;
    float coarse=noise(cells*.55), grit=noise(cells*3.7);
    cells+=vec2(noise(cells*.62+6.),coarse)*1.3;
    vec3 plate=plates(cells+.15*grit);
    float boundary=mound+.11*(coarse-.5)+.095*(plate.z-.35);
    float alpha=smoothstep(-.053,.08,boundary+.063*(grit-.5));
    float height=smoothstep(.008,.33,plate.z);
    float rim=exp(-plate.z*(9.+7.*coarse));
    float faceLight=clamp(.48+.84*plate.y-.45*plate.x+.32*(grit-.5),0.,1.);
    float dust=state.b*smoothstep(.32,.68,coarse+.45*plate.y);
    vec3 shell=mix(vec3(.062,.047,.039),vec3(.23,.205,.17),dust);
    shell*=height*(.35+faceLight)*(.56+.9*grit);
    float hollow=noise(cells*.28+11.);
    float radiant=sqrt(state.r)*clamp(.67+.42*hollow+.24*coarse,0.,1.12);
    float chips=smoothstep(.54,.89,grit+.18*plate.y)*smoothstep(.45,.72,hollow);
    float exposed=(rim*(.42+.75*coarse)+.65*chips+.34*smoothstep(.42,.78,grit*.52+coarse*.51+.22*plate.y))*smoothstep(.015,.23,boundary);
    float cavities=smoothstep(.35,.76,hollow+.27*(coarse-.5)+.22*(grit-.5));
    float interior=smoothstep(-.54,-.27,p.y);
    vec3 glow=embers(radiant)*exposed*cavities*(.28+.72*interior);
    shell+=vec3(.08,.071,.061)*(1.-interior)*grit;
    shell+=vec3(.12,.038,.007)*state.r*faceLight*(.3+.7*coarse);
    return vec4((shell+glow)*alpha,alpha);
}
void main() {
    vec2 p=(uv-lightPos)*viewScale/span;
    if(abs(p.x)>1.16 || p.y<-.66 || p.y>.45){color=vec4(0);return;}
    vec3 state=texture(lifecycle,p/vec2(2.32,.95)+vec2(.5,.6)).rgb;
    float dustNoise=noise(p*vec2(21.,49.)+seed);
    vec2 ashPos=(p-vec2(-.015,-.39))*vec2(.91,6.4);
    float ash=1.-smoothstep(.76,1.08,length(ashPos)+.18*(dustNoise-.5));
    float speck=noise(p*vec2(124.,91.)+seed);
    vec3 dust=vec3(.11,.081,.060)*(.33+.80*dustNoise+.44*speck);
    dust+=embers(state.r*.85)*smoothstep(.67,.89,dustNoise*.62+speck*.56)*.55;
    vec4 coals=coalBank(p,state);
    vec4 result=coals+vec4(dust*ash,ash)*(1.-coals.a);
    if(coal<1.){
        float r=radius*(.18+.82*sqrt(mass));
        for(int i=0;i<3;i++){
            vec2 a,b;
            if(i==0){a=vec2(-.77,-.16);b=vec2(.14,.155);}
            else if(i==1){a=vec2(-.27,-.245);b=vec2(.82,.073);}
            else {a=vec2(-.87,-.065);b=vec2(.51,-.272);}
            vec4 logLayer=timber(p,a,b,r*(i==2?1.14:(i==1?.76:.96)),seed+float(i)*7.19,state)*(1.-coal);
            vec2 axis=b-a;
            float reach=clamp(dot(p-a,axis)/dot(axis,axis),0.,1.);
            vec2 shadow=p-a-axis*reach-vec2(.014,-.044);
            result.rgb*=1.-.53*exp(-dot(shadow,shadow)/(r*r*1.8));
            result=logLayer+result*(1.-logLayer.a);
        }
    }
    color=vec4(result.rgb*.25,result.a);
}
