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
    vec2 mat=fibre*vec2(4.5,23.)+id;
    vec2 warp=vec2(noise(mat*.54),noise(mat*.54+8.));
    vec3 plate=plates(mat+warp*1.3);
    float fissure=1.-smoothstep(.007,.15,plate.z);
    vec2 strands=fibre*vec2(5.,68.)+id+warp*.45;
    float grain=noise(strands);
    float fibreTip=noise(strands*vec2(3.4,2.1));
    float woody=noise(mat*.56+id);
    float lift=(noise(strands+vec2(0.,.20))-grain)*2.1;
    float normalY=clamp(sy+lift+.18*plate.y,-.99,.99);
    float roundness=sqrt(1.-normalY*normalY);
    float key=max(0.,normalY*.89+roundness*.36);
    float mantle=smoothstep(.22,.74,woody+.18*grain);
    float reflecting=.32+.68*state.r;
    vec3 char=vec3(.035,.032,.031)*(1.+fibreTip);
    vec3 splitWood=mix(vec3(.33,.19,.094),vec3(.19,.109,.068),state.g)*(.6+.65*grain+.40*fibreTip);
    vec3 wood=mix(char,splitWood,mantle*(1.-state.g*.6));
    float dust=state.b*smoothstep(.28,.65,grain+.25*fibreTip);
    wood+=dust*vec3(.19,.16,.13)*smoothstep(.4,.8,woody);
    wood*=vec3(.32,.43,.58)+key*reflecting*vec3(3.9,2.1,1.08);
    wood*= (.26+.74*grain*grain)*(1.-.85*fissure);
    wood+=reflecting*vec3(.23,.095,.03)*pow(max(0.,normalY),4.)*(.25+.75*fibreTip);
    float contact=pow(max(0.,-normalY),2.6)*state.r;
    wood+=vec3(.23,.050,.009)*contact*(.45+.7*woody);
    float pocket=noise(fibre*vec2(2.5,10.)+id*1.7);
    float breach=smoothstep(.42,.81,pocket+.22*lift);
    float hot=state.r*clamp(.24+.78*breach+.20*abs(sy),0.,1.15);
    float split=smoothstep(.53,.87,noise(strands*vec2(.45,1.3)+id));
    wood+=embers(hot)*breach*(fissure*(.34+1.62*smoothstep(.38,.72,grain))+.17*split*smoothstep(.58,.88,grain));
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
// Overlapping clinker nodules are shaded as individual fractured solids.
vec4 coalBank(vec2 p,vec3 state){
    float gritBed=noise(p*vec2(27.,48.)+seed);
    float hollow=length((p-vec2(0.,-.19))*vec2(1.02,4.35));
    float bed=(1.-smoothstep(.76,1.04,hollow+.075*gritBed))*.96;
    vec3 peat=vec3(.045,.027,.022)*(.68+.8*gritBed);
    peat+=embers(state.r)*smoothstep(.37,.84,noise(p*vec2(8.,17.)+seed))*.16;
    vec4 result=vec4(peat*bed,bed);
    for(int row=0; row<3; row++){
        float depth=float(row);
        float pitch=.127+.019*depth+.010*coal;
        float offset=hash(vec2(depth+seed,9.))*4.;
        float column=floor(p.x/pitch+offset);
        for(int k=-1;k<=1;k++){
            float index=column+float(k);
            vec2 id=vec2(index+seed,depth*8.31+seed);
            float roll=hash(id+11.);
            float cx=(index-offset+.15+.71*hash(id+7.))*pitch;
            float mound=sqrt(max(0.,1.-cx*cx));
            if(abs(cx)>.99 || mound<.05) continue;
            float cy=-.15+(.12-depth*.096)*mound+
                     .105*(hash(id+1.7)-.5);
            vec2 extent=vec2(pitch*(.39+.40*roll),
                     (.042+.050*hash(id+6.1))*(.50+.50*mound));
            vec2 v=(p-vec2(cx,cy))/extent;
            v.y+=v.x*(roll-.5)*.84;
            if(any(greaterThan(abs(v),vec2(1.35))))continue;
            float facet=max(abs(v.x)*.91+.25*abs(v.y),abs(v.y)*.86+.25*abs(v.x));
            float crag=noise(v*2.5+id*3.1);
            float grit=noise(v*7.+id*1.9);
            float hull=facet+.27*crag+.085*grit;
            float aa=max(fwidth(p.y)/extent.y,.025);
            float alpha=1.-smoothstep(.97-aa,.97+aa,hull);
            if(alpha<.001)continue;
            float lateral=v.x*.63+(crag-.5)*.75;
            float vertical=v.y*.72+(grit-.5)*.42;
            float diffuse=clamp(.3-lateral*.29+vertical*.69,.09,.98);
            float pulsing=state.r*(.68+.56*hash(id+28.));
            float ash=state.b*(.4+1.2*roll)*smoothstep(.29,.72,crag+v.y*.34);
            vec3 crust=vec3(.063,.048,.045)*(.45+grit+crag*.3)+vec3(.22,.19,.16)*ash*smoothstep(.45,.72,grit);
            vec3 mineral=crust*(vec3(.55,.65,.82)+diffuse*vec3(2.4,1.3,.73));
            // Broad hot interiors break through the shell in isolated pockets.
            float exposed=smoothstep(.48,.84,noise(v*2.7+id)+.14*roll-.20*v.y);
            float lobe=clamp(.64+roll*.41-.19*v.y+.2*(grit-.5),0.,1.);
            mineral+=embers(pulsing*lobe)*exposed*(.26+.80*roll);
            if(roll>.64){
                vec3 fracture=plates(v*vec2(.52,1.13)+id*.8+crag*.78);
                mineral+=embers(pulsing)*exposed*(1.-smoothstep(.015,.13,fracture.z))*.72;
            }
            result=vec4(mineral*alpha,alpha)+result*(1.-alpha);
        }
    }
    return result;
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
            result=logLayer+result*(1.-logLayer.a);
        }
    }
    color=vec4(result.rgb*.25,result.a);
}
