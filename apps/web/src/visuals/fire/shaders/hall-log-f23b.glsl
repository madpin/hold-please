uniform sampler2D lifecycle;
uniform vec2 lightPos, viewScale;
uniform float span, radius, coal, mass;

vec4 oakLog(vec2 p,vec2 a,vec2 b,float thickness,float id,vec3 state,float fuzz) {
    vec2 axis=normalize(b-a);
    float len=length(b-a);
    vec2 q=vec2(dot(p-a,axis),dot(p-a,vec2(-axis.y,axis.x)));
    if(abs(q.y)>thickness*1.6 || q.x<-.2 || q.x>len+.24) return vec4(0.);
    float n=noise(vec2(q.x*8.,id));
    q.y+=thickness*(.14*sin(q.x*3.1+id)+.17*(n-.5));
    float r=thickness*(.84+.24*n-.21*q.x/len);
    float bevel=noise(q*vec2(61.,69.)+id)-.5;
    float cut=q.x-len+.31*q.y;
    float capX=cut/(r*.62);
    float body=max(abs(q.y)-r,max(-q.x-.10,cut));
    float capDistance=(length(vec2(capX,q.y/r))-.99)*r;
    float outline=min(body,capDistance)+.028*bevel;
    float mask=cover(outline,fuzz);
    if(mask<=.001) return vec4(0.);

    float v=clamp(q.y/r,-.998,.998);
    float cylinder=sqrt(1.-v*v);
    vec2 grain=vec2(q.x*4.8,asin(v)*2.8)+vec2(id,-id*.61);
    grain.y+=.46*noise(grain*.64+13.)+.14*q.x;
    float flaky=noise(grain*vec2(3.1,8.5));
    float split=edge(noise(grain*vec2(1.71,7.3))-.49,34.);
    vec2 warp=vec2(noise(grain*.91),noise(grain*.73+17.))-.5;
    vec4 plate=pebbleField(grain*vec2(1.9,1.35)+warp*.87);
    float fissure=edge(plate.z,12.)*(.25+.75*noise(grain*4.8));
    float raised=smoothstep(.021,.22,plate.z);
    float ash=pow(noise(grain*.76+19.),2.)*(.46+.76*state.b);
    float char=cloud(grain*vec2(.72,1.2));
    vec3 graphite=mix(vec3(.029,.024,.021),vec3(.183,.168,.148),ash*(.53+.67*flaky));
    vec3 bark=mix(graphite,vec3(.169,.100,.053),smoothstep(.59,.87,char+.09*flaky)*.43);
    float lighting=max(.10,.62*cylinder+.61*v-.37*plate.x+.28*plate.y);
    bark*=vec3(.64,.62,.65)+(1.29+.92*state.r)*lighting*vec3(1.,.51,.25);
    bark*=(.73+.27*flaky-.27*split)*(.49+.51*raised);
    float patches=smoothstep(.35,.68,char+.18*flaky);
    float hotSeam=max(.25*split,fissure)*patches*(.44+.66*plate.w);
    bark+=vec3(.97,.229,.031)*hotSeam*state.r*(.32+.68*cylinder);
    bark+=vec3(.22,.077,.024)*state.r*raised*pow(max(0.,v),2.1)*(.33+.67*flaky);

    vec2 end=vec2(capX+.22,v+.10);
    float angle=atan(end.y,end.x);
    float grainRadius=length(end)+.11*noise(end*4.+id);
    float rings=.5+.5*sin(grainRadius*38.+4.*noise(end*3.));
    float checks=edge(sin(angle*3.5+noise(end*9.)*.8),27.)*smoothstep(.26,.64,grainRadius);
    float crust=smoothstep(.49,1.08,grainRadius+.11*flaky);
    vec3 oak=mix(vec3(.146,.086,.055),vec3(.291,.18,.112),rings);
    oak*=.32+.67*noise(end*12.+id)+.47*state.r;
    oak=mix(oak,graphite*.62,crust*.89);
    oak*=1.-.72*checks;
    oak+=vec3(.21,.081,.017)*state.r*max(0.,v)*(.41+.59*rings);
    float endMask=cover(capDistance,fuzz)*smoothstep(-.48,-.17,capX);
    return vec4(mix(bark,oak,endMask)*mask,mask);
}

float contact(vec2 p,vec2 a,vec2 b,float thickness) {
    vec2 shift=vec2(.008,-.46*thickness);
    float d=segment(p,a+shift,b+shift);
    return exp(-sq(d/(.81*thickness)));
}

void main() {
    vec2 p=(uv-lightPos)*viewScale/span;
    if(abs(p.x)>1.18 || p.y<-.63 || p.y>.43) {
        color=vec4(0.);
        return;
    }
    vec3 state=texture(lifecycle,p/vec2(2.32,.95)+vec2(.5,.6)).rgb;
    float crust=oval(p-vec2(-.024,-.235),vec2(1.018,.289));
    float noiseEdge=cloud(p*vec2(11.,17.))-.5;
    float bank=cover(crust+.10*noiseEdge,.039);
    if(bank<.001 && p.y<-.41) {
        color=vec4(0.);
        return;
    }
    vec2 rubble=p*vec2(25.,31.);
    rubble+=.71*vec2(noise(rubble*.48),noise(rubble*.51+78.));
    vec4 chip=pebbleField(rubble);
    float face=smoothstep(.013,.18,chip.z);
    float variation=noise(p*vec2(7.5,12.5)+8.);
    float warmth=state.r*fall((p-vec2(.01,-.079))*vec2(.87,2.25));
    float hot=clamp(warmth*(.65+.65*chip.w)+.23*variation,0.,1.0);
    float light=hot*(.29+.71*smoothstep(.18,.79,variation+.29*chip.w));
    float crevice=edge(chip.z,11.+8.*chip.w);
    float flecks=smoothstep(.72,.91,noise(rubble*2.9)+.23*variation);
    vec3 ember=vec3(2.30*pow(light,1.8),.64*pow(light,2.8),.06*pow(light,4.0));
    ember*=.22+.78*crevice+.88*flecks;
    vec3 slag=mix(vec3(.046,.032,.024),vec3(.166,.130,.092),chip.w*face);
    slag*=(.48+.38*grit(p)+.52*state.b)*(.68+.57*max(0.,chip.y));
    vec4 bed=vec4((ember+slag)*bank,bank);

    if(coal<1.) {
        float r=radius*(.18+.82*sqrt(mass));
        vec2 a=vec2(-.74,-.08);
        vec2 b=vec2(.19,.132);
        vec2 c=vec2(-.49,-.277);
        vec2 d=vec2(.71,.059);
        vec2 e=vec2(-.80,-.122);
        vec2 f=vec2(.44,-.300);
        bed.rgb*=1.-.76*(1.-coal)*contact(p,a,b,r*.94);
        vec4 back=oakLog(p,a,b,r*.95,seed+7.,state,.023)*(1.-coal);
        bed=back+bed*(1.-back.a);
        bed.rgb*=1.-.72*(1.-coal)*contact(p,c,d,r*.91);
        vec4 middle=oakLog(p,c,d,r*.89,seed+23.,state,.010)*(1.-coal);
        bed=middle+bed*(1.-middle.a);
        bed.rgb*=1.-.55*(1.-coal)*contact(p,e,f,r*1.16);
        vec4 front=oakLog(p,e,f,r*1.16,seed+47.,state,.005)*(1.-coal);
        bed=front+bed*(1.-front.a);
    }
    color=vec4(bed.rgb*.25,bed.a);
}
