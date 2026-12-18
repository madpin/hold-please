vec4 torchPlume(vec2 q,float t) {
    if(q.y<-.12 || q.y>1.48 || abs(q.x)>2.35) return vec4(0.);
    int slices=detail.x>1.5?7:3;
    float transmittance=1.;
    vec3 radiance=vec3(0.);
    float y=max(0.,q.y);
    for(int i=0;i<7;i++){
        if(i>=slices) break;
        float z=(float(i)+.5)/float(slices)*2.-1.;
        vec2 flow=vec2(q.x*1.52+z*2.7,q.y*3.4-t*3.12);
        float curl=noise(flow*.62+vec2(z*3.2,t*.38))-.48;
        float density=cloud(flow+vec2(curl*2.,curl*.89));
        float folds=noise(flow*vec2(2.8,1.79)+vec2(density,curl));
        float width=.67+.29*sin(y*3.2)-.40*smoothstep(.15,1.27,y);
        float x=q.x+curl*(.74+.84*y)+z*.22;
        float boundary=1.-length(vec2(x/width,z*(.88+.67*y)));
        boundary+=(density-.51)*(.85+1.55*y)+(folds-.5)*.24;
        float ignition=smoothstep(-.095,.10,q.y+.075*(density-.35));
        float veil=smoothstep(-.36,.41,boundary)*ignition*(1.-smoothstep(.88,1.44,y));
        float flame=veil*(1.-smoothstep(.54,.94,y+.19*(.49-density)));
        float smoke=max(0.,veil-flame)*(.43+.57*folds);
        float hot=clamp(.19+.39*boundary+.68*density-.30*y,0.,1.);
        vec3 emission=temperature(hot)*vec3(1.,.80,.57);
        float f=flame*1.56/float(slices);
        float m=smoke*(.62+.49*detail.y)/float(slices);
        radiance+=transmittance*(emission*f+vec3(.118,.081,.065)*m);
        transmittance*=1.-f*.63-m*.84;
    }
    return vec4(radiance,1.-transmittance);
}
void main() {
    vec2 p=scenePoint();
    float t=motion.x;
    float whorl=noise(vec2(t*1.7,28.));
    float wind=.15+.59*(whorl-.38)+motion.w*.35;
    vec2 lamp=vec2(wind*.081+.011*(whorl-.5),.126+.018*(whorl-.5));
    vec3 c=stoneHall(p,lamp,-.37);
    vec2 soot=p-vec2(.055,.108);
    c*=1.-.53*exp(-sq(soot.x/(.08+.21*max(0.,soot.y)))-sq(soot.y/.36))*
        smoothstep(-.14,.045,soot.y)*(.63+.37*cloud(p*14.));

    vec2 plate=p-vec2(-.109,-.193);
    float bracket=oval(plate,vec2(.054,.087));
    float strut=segment(p,vec2(-.123,-.237),vec2(-.029,-.155))-.012;
    float curled=abs(oval(p-vec2(-.084,-.200),vec2(.045,.037)))-.006;
    float arm=min(strut,curled);
    float stem=segment(p,vec2(-.070,-.307),vec2(.007,-.021));
    float occlusion=cover(oval(plate-vec2(-.018,-.012),vec2(.068,.095)),.019);
    occlusion=max(occlusion,cover(arm-.024,.020)*.86);
    c*=1.-.78*occlusion;
    vec2 rivet=p-vec2(-.110,-.191);
    rivet.y=abs(rivet.y)-.059;
    float bolt=length(rivet)-.008;
    float light=length(warm((p-lamp)*vec2(3.2,2.2),.38));
    vec3 iron=metal(p,bracket,light)+metal(plate,bolt,light)*cover(bolt,.002)*1.8;
    iron+=vec3(.28,.122,.042)*light*edge(bracket+.003,227.)*
        smoothstep(-.02,.04,plate.x+plate.y*.34);
    c=mix(c,iron,cover(bracket,.0022));
    vec3 forged=metal(p,arm,light)+vec3(.32,.147,.05)*light*edge(arm+.003,275.);
    c=mix(c,forged,cover(arm,.0022));
    float stock=stem-(.016+.009*smoothstep(-.21,-.019,p.y));
    vec3 wood=timber(vec2(p.y,p.x-.242*p.y))*vec3(.31,.28,.26);
    wood*=.61+.84*light*exp(-stem*38.);
    c=mix(c,wood,cover(stock,.0021));
    float braid=max(abs(p.x-.18*p.y)-(.025+.18*(p.y+.028)),
                    max(p.y-.004,-p.y-.086));
    float charred=noise(p*vec2(83.,164.));
    float wrap=edge(fract(p.y*122.+p.x*15.)-.5,15.);
    vec3 pitch=vec3(.055,.029,.017)+temperature(.12)*fire.x*
        pow(charred,.9)*exp(-abs(p.y)*31.)*(.09+.66*wrap);
    c=mix(c,pitch,cover(braid,.003));
    for(int i=0;i<2;i++) {
        float y=float(i)*.055-.154;
        float strap=box(vec2(p.x-.24*p.y+.004,p.y-y),vec2(.021,.007));
        c=mix(c,metal(p,strap,light),cover(strap,.0022));
    }

    float height=(.22+.25*fire.x+.10*fire.z)*(1.-.49*fuel.z)*(.89+.18*whorl);
    float bend=smoothstep(.011,.27,p.y);
    float curl=(noise(vec2(p.y*8.6-t*2.1,14.))-.5)*.069*bend;
    vec2 flame=vec2((p.x-wind*max(0.,p.y)*.65+curl)/(.059+.062*fire.z),p.y/height);
    vec4 plume=torchPlume(flame,t);
    float strength=min(1.,fire.x*1.73)*(1.-.88*fuel.w);
    c=c*(1.-plume.a*.76*strength)+plume.rgb*.77*strength;
    c+=vec3(.27,.092,.019)*fire.x*sq(fall((p-lamp)*vec2(10.,7.)));
    c+=sparks(p-vec2(.007,.012),.34,.40,.65+motion.w*.3)*fire.x*(1.-max(fuel.y,fuel.w));
    float pier=uv.x+.085*uv.y-.068;
    c=mix(c,vec3(.017,.020,.025)+vec3(.050,.027,.014)*edge(pier,60.)*fire.y,cover(pier,.018));
    finishScene(c);
}
