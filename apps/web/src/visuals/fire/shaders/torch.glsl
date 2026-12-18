void main() {
    vec2 p=scenePoint();
    float t=motion.x;
    float whorl=noise(vec2(t*1.7,28.));
    float wind=.15+.59*(whorl-.38)+motion.w*.35;
    vec2 lamp=vec2(wind*.081,.115);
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

    float rise=max(0.,p.y-.065);
    float drag=wind*rise+.076*sin(rise*13.-t*.89)*smoothstep(0.,.31,rise);
    vec2 plume=vec2(p.x-drag,rise);
    float smoke=sq(fall(plume*vec2(1./(.048+.29*rise),2.1)))*smoothstep(0.,.10,rise);
    smoke*=cloud(vec2(plume.x*19.,rise*11.-t*.95)+noise(plume*25.))*
        (detail.y+.45*fuel.x);
    c=mix(c,vec3(.027,.024,.029)+vec3(.094,.042,.022)*exp(-rise*6.),smoke*1.22);
    float height=(.20+.24*fire.x+.11*fire.z)*(1.-.49*fuel.z)*(.91+.15*whorl);
    float bend=smoothstep(.011,.26,p.y);
    float curl=(noise(vec2(p.y*11.5-t*2.7,14.))-.5)*.064*bend;
    vec2 flame=vec2((p.x-wind*max(0.,p.y)*.65+curl)/(.064+.052*fire.z),p.y/height);
    flame.y+=(noise(vec2(flame.x*1.1,t*3.1))-.5)*.11;
    vec3 glow=flameVolume(flame,t,fuel.y,1.14);
    float breakup=cloud(vec2(flame.x*2.9,flame.y*5.7-t*1.36));
    float softTip=1.-smoothstep(.48,.79,flame.y+.24*(breakup-.45));
    float holes=smoothstep(.22,.62,breakup);
    glow*=softTip*mix(.47,1.0,holes);
    float splitX=.31+.23*noise(vec2(t*2.1,42.));
    vec2 side=vec2(flame.x*1.39+splitX,flame.y*1.17+.08);
    vec3 fork=flameVolume(side,t+1.17,fuel.y,.93)*
        (1.-smoothstep(.68,1.02,side.y));
    glow+=fork*(.29+.37*smoothstep(.15,.55,flame.y));
    c+=glow*vec3(.93,.79,.60)*min(.81,fire.x*1.91)*(1.-.88*fuel.w);
    float transition=smoke*exp(-sq((rise-.21)/.15));
    c+=vec3(.125,.044,.014)*transition*fire.x;
    c+=vec3(.37,.121,.023)*fire.x*sq(fall((p-lamp)*vec2(9.,6.)));
    c+=sparks(p-vec2(.007,.012),.34,.40,.65+motion.w*.3)*fire.x*(1.-max(fuel.y,fuel.w));
    float pier=uv.x+.085*uv.y-.068;
    c=mix(c,vec3(.017,.020,.025)+vec3(.050,.027,.014)*edge(pier,60.)*fire.y,cover(pier,.018));
    finishScene(c);
}
