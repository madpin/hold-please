void main() {
    vec2 p=scenePoint();
    float t=motion.x;
    float wind=.37+.46*(noise(vec2(t*1.7,28.))-.38)+motion.w*.35;
    vec2 lamp=vec2(wind*.081,.115);
    vec3 c=stoneHall(p,lamp,-.37);
    vec2 soot=p-vec2(.02,.13);
    c*=1.-.53*exp(-sq(soot.x/(.08+.21*max(0.,soot.y)))-sq(soot.y/.36))*
        smoothstep(-.16,.037,soot.y)*cloud(p*14.);

    vec2 plate=p-vec2(-.063,-.188);
    float bracket=oval(plate,vec2(.044,.094));
    float stem=segment(p,vec2(-.065,-.313),vec2(.006,-.022));
    float strut=segment(p,vec2(-.067,-.237),vec2(-.023,-.15))-.009;
    float frame=min(bracket,strut);
    float contact=cover(frame-.019,.015);
    c*=1.-.72*contact;
    float bolt=min(oval(plate-vec2(0.,.062),vec2(.008)),oval(plate+vec2(0.,.061),vec2(.009)));
    float light=length(warm((p-lamp)*vec2(3.2,2.2),.38));
    vec3 iron=metal(p,frame,light)+metal(plate,bolt,light)*cover(bolt,.002)*1.5;
    c=mix(c,iron,cover(frame,.003));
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
    float height=(.18+.28*fire.x+.15*fire.z)*(1.-.49*fuel.z);
    float curl=.029*sin(32.*p.y-t*4.2)*smoothstep(.018,.19,p.y);
    vec2 flame=vec2((p.x-wind*max(0.,p.y)*.69+curl)/(.043+.044*fire.z),p.y/height);
    vec3 glow=turbulentFlame(flame,t,fuel.y);
    glow+=turbulentFlame(vec2(flame.x*1.8+.41,flame.y*1.65),t+.48,fuel.y)*.27;
    c+=glow*(.71+.25*noise(flame*vec2(3.2,8.)-vec2(t,t*5.)))*min(1.0,fire.x*2.7)*(1.-.88*fuel.w);
    c+=vec3(.37,.121,.023)*fire.x*sq(fall((p-lamp)*vec2(9.,6.)));
    c+=sparks(p-vec2(.007,.012),.34,.40,.65+motion.w*.3)*fire.x*(1.-max(fuel.y,fuel.w));
    float pier=uv.x+.085*uv.y-.068;
    c=mix(c,vec3(.017,.020,.025)+vec3(.050,.027,.014)*edge(pier,60.)*fire.y,cover(pier,.018));
    finishScene(c);
}
