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
    float ash=pow(noise(grain*.76+19.),2.)*(.46+.76*state.b);
    float char=cloud(grain*vec2(.72,1.2));
    vec3 graphite=mix(vec3(.042,.032,.026),vec3(.182,.162,.139),ash*(.65+.54*flaky));
    vec3 bark=mix(graphite,vec3(.166,.099,.056),smoothstep(.59,.87,char+.09*flaky)*.53);
    float light=max(.10,.74*cylinder+.57*v);
    bark*=vec3(.69,.64,.65)+(1.1+.92*state.r)*light*vec3(1.,.51,.25);
    bark*=.78+.22*flaky-.31*split;
    float hotSeam=smoothstep(.57,.81,char+.14*flaky)*split;
    bark+=vec3(.67,.124,.015)*hotSeam*state.r*(.32+.68*cylinder);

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
    vec4 chip=pebbleField(p*vec2(25.,29.)+vec2(noiseEdge,0.));
    float face=smoothstep(.011,.15,chip.z);
    float cavities=smoothstep(.44,.80,noise(p*6.+8.));
    float warmth=state.r*fall((p-vec2(.01,-.047))*vec2(.94,2.44));
    vec3 ember=vec3(2.00*pow(warmth,2.),.38*pow(warmth,3.),.027)*
        (1.-.83*face)*cavities*(.43+.75*chip.w);
    vec3 slag=mix(vec3(.035,.025,.018),vec3(.137,.101,.072),chip.w*face);
    slag*=.48+.38*grit(p)+.52*state.b;
    vec4 bed=vec4((ember+slag)*bank,bank);

    if(coal<1.) {
        float r=radius*(.18+.82*sqrt(mass));
        vec2 a=vec2(-.74,-.08);
        vec2 b=vec2(.19,.132);
        vec2 c=vec2(-.49,-.277);
        vec2 d=vec2(.71,.059);
        vec2 e=vec2(-.80,-.122);
        vec2 f=vec2(.44,-.300);
        bed.rgb*=1.-.76*contact(p,a,b,r*.94);
        vec4 back=oakLog(p,a,b,r*.95,seed+7.,state,.023)*(1.-coal);
        bed=back+bed*(1.-back.a);
        bed.rgb*=1.-.72*contact(p,c,d,r*.91);
        vec4 middle=oakLog(p,c,d,r*.89,seed+23.,state,.010)*(1.-coal);
        bed=middle+bed*(1.-middle.a);
        bed.rgb*=1.-.74*contact(p,e,f,r*1.16);
        vec4 front=oakLog(p,e,f,r*1.16,seed+47.,state,.005)*(1.-coal);
        bed=front+bed*(1.-front.a);
    }
    color=vec4(bed.rgb*.25,bed.a);
}
