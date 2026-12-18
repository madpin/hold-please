#define HAS_SURROUND
vec3 surround(vec2 p) {
    float power=heat*lightPulse(3.1);
    float spill=power*mix(1.05,1.76,door);
    vec3 c=cabin(p,spill);
    float grit=noise(p*245.);
    // The top recedes up and right; the flue exits through a heat-stained wall thimble.
    vec2 thimble=p-vec2(.066,.483);
    c*=1.-.49*blob(thimble,vec2(6.,9.));
    float plate=length(thimble*vec2(1.,1.15))-.105;
    c=mix(c,metal(plate,grit,power*.85),mask(plate));
    vec2 tube=p-vec2(.042,.23);
    float pipe=line(p,vec2(.042,.198),vec2(.042,.425))-.054;
    pipe=min(pipe,line(p,vec2(.042,.425),vec2(.067,.481))-.054);
    float bend=smoothstep(.401,.481,p.y);
    float lateral=(tube.x-.024*bend)/.054;
    float stripe=exp(-10.24*(lateral+.44)*(lateral+.44));
    vec3 flue=vec3(.034,.039,.043)+vec3(.060,.068,.075)*stripe+
              amber*power*(.08+.22*stripe)*exp(-abs(p.y-.228)*5.5);
    flue*=.83+.24*grit;
    flue+=vec3(.082,.069,.056)*exp(-abs(p.y-.375)*450.);
    c=mix(c,flue,mask(pipe));
    vec2 slabUV=vec2(p.x-.61*(p.y+.247),p.y+.247);
    float stone=box(slabUV,vec2(.424,.054),.013);
    vec3 slab=vec3(.047,.050,.056)*(.69+.40*grit);
    slab+=amber*spill*(.14+.41*blob(p-vec2(-.018,-.26),vec2(4.,8.)))*(.65+.35*grit);
    slab*=mix(.45,1.,smoothstep(-.046,-.041,slabUV.y));
    slab+=vec3(.093,.066,.049)*exp(-abs(slabUV.y+.042)*380.);
    c=mix(c,slab,mask(stone));
    for(int i=0;i<2;i++){
        float x=i==0?-.239:.225;
        vec2 sole=vec2(x+sign(x)*.016,-.232);
        c*=1.-.84*blob(p-sole,vec2(17.,91.));
        vec2 leg=p-sole;
        float foot=box(vec2(leg.x+sign(x)*leg.y*.27,leg.y-.041),
                       vec2(.020+.009*exp(-abs(leg.y)*61.),.041),.006);
        c=mix(c,metal(foot,grit,power*.83),mask(foot));
    }
    float side=box(vec2(p.x-.030,p.y-.047),vec2(.286,.189),.022);
    c=mix(c,metal(side,grit,power*.54),mask(side));
    float top=box(vec2(p.x-.006-.89*(p.y-.211),p.y-.211),vec2(.285,.018),.009);
    c=mix(c,vec3(.060,.062,.064)+amber*.16*spill*(.69+.31*grit),mask(top));
    float collar=box(p-vec2(.042,.232),vec2(.071,.011),.006);
    c=mix(c,metal(collar,grit,power)+vec3(.065,.046,.032),mask(collar));
    float body=box(p-vec2(-.017,.02),vec2(.29,.194),.031);
    float rim=exp(-abs(body+.023)*162.);
    vec3 iron=metal(body,grit,power)+rim*vec3(.091,.078,.069)
             +vec3(.33,.061,.022)*smoothstep(.50,1.,burn)*blob(p,vec2(4.5,8.));
    iron+=amber*.077*power*blob(p-vec2(-.015,-.094),vec2(4.,11.));
    c=mix(c,iron,mask(body));
    float opening=box(p-vec2(-.024,.025),vec2(.216,.130),.027);
    if(opening<.004) {
        vec2 q=p+vec2(.020,.068);
        q.x+=haze*.008*sin(p.y*79.-phase*4.+noise(p*44.)*3.);
        float lining=noise(p*26.)*.28+.64;
        float backLight=blob(q-vec2(.032,.024),vec2(5.1,10.));
        vec3 fire=vec3(.027,.014,.010)+amber*power*.49*backLight*lining;
        fire*=.80+.20*smoothstep(.002,.013,abs(abs(p.x)-.157));
        for(int i=0;i<5;i++){
            float j=float(i);
            float rnd=hash(vec2(j,seed));
            vec2 root=vec2((j-2.)*.069,-.010+ .014*rnd);
            float t=phase*(2.2+rnd)+j*2.7;
            float tall=(.12+.117*rnd)*flameSize*(.36+.99*burn)*(1.+.17*sin(t));
            vec2 flame=q-root;
            float radius=.041+.024*rnd;
            vec3 emission=plume(flame,radius,tall,.45*sin(j*4.),t,false);
            if(detail>0 && abs(flame.x)<2.8*radius && flame.y<tall*1.32){
                // Integrate near and far folds through the translucent flame column.
                for(int slice=0;slice<3;slice++){
                    float z=float(slice)-1.;
                    vec2 offset=vec2(z*radius*.32,.012*(.5+z));
                    emission+=.39*plume(flame-offset,radius*(.73+.16*z),tall*(1.+.15*z),
                                        .56*sin(j+z),t+1.6*z+.8,false);
                }
                emission*=.55;
            }
            fire+=burn*1.23*emission;
        }
        fire=logSurface(p,fire,vec2(-.171,-.052),vec2(.140,-.068),.027,heat*.76,false);
        fire=logSurface(p,fire,vec2(-.138,-.077),vec2(.116,-.032),.019,heat*.63,false);
        if(sparks>0.) {
            for(int i=0;i<12;i++){
                float h=hash(vec2(float(i),seed+92.));
                float a=fract(phase*(.61+h*.89)+h*13.);
                vec2 pos=vec2((h-.5)*.30+sin(a*4.+h*20.)*.027,-.064+a*.18);
                vec2 d=(p-pos)*vec2(470.,mix(440.,150.,h*h*h));
                fire+=amber*burn*sparks*exp(-dot(d,d))*pow(1.-a,2.)*(.25+3.*pow(h,5.));
            }
        }
        float mist=noise(q*vec2(19.,23.)+vec2(0.,-phase*.43));
        fire+=amber*smoke*.042*mist*smoothstep(.03,.16,q.y);
        c=mix(c,fire,mask(opening));
    }
    // Project the swinging leaf from its hinge; the near edge grows as it approaches the eye.
    const vec2 hinge=vec2(-.261,.029);
    float angle=door*1.48;
    float width=.480*(cos(angle)-.36*sin(angle));
    float projected=(p.x-hinge.x)/(abs(width)<.002?.002:width);
    float across=clamp(projected,0.,1.);
    float lift=sin(angle)*across;
    vec2 leaf=vec2((projected-.5)*.48,(p.y-hinge.y+.032*lift)/(1.+.18*lift));
    float frame=box(leaf,vec2(.240,.148),.024);
    float glass=box(leaf,vec2(.204,.118),.020);
    if(frame<.006){
        float soot=smoothstep(.49,1.19,length(leaf/vec2(.212,.127)))*
                   (.49+.36*noise(leaf*vec2(38.,16.))+.11*grit);
        vec2 reflection=(leaf-vec2(.112,.051))*mat2(1.,.11,-.16,1.);
        float windowImage=1.-smoothstep(-.023,.022,box(reflection,vec2(.057,.066),.006));
        windowImage*=smoothstep(.001,.010,min(abs(reflection.x),abs(reflection.y)));
        vec3 pane=c*(.92-.59*soot)+vec3(.023,.037,.060)*windowImage+vec3(.023,.018,.016)*soot;
        vec3 casting=metal(frame,grit,power*.66);
        casting+=vec3(.23,.129,.054)*power*exp(-abs(glass-.006)*225.);
        c=mix(c,mix(casting,pane,mask(glass)),mask(frame));
    }
    for(int i=0;i<2;i++){
        vec2 joint=p-hinge-vec2(0.,i==0?-.092:.087);
        float pin=box(joint,vec2(.012,.029),.005);
        vec3 knuckle=vec3(.065,.064,.061)+vec3(.235,.15,.082)*exp(-abs(joint.x+.004)*141.);
        knuckle*=.70+.30*smoothstep(.001,.005,abs(joint.y+.006));
        c=mix(c,knuckle,mask(pin));
    }
    vec2 latch=hinge+vec2(.96*width,-.019-.031*sin(angle));
    float boss=length((p-latch)*vec2(.92,1.))-.018;
    c=mix(c,metal(boss,grit,power)+vec3(.08,.063,.045),mask(boss));
    vec2 grip=latch+vec2(.024,-.032);
    float stem=line(p,latch,grip)-.006;
    float handle=line(p,grip,grip+vec2(.040,.004))-.009;
    c=mix(c,metal(min(stem,handle),grit,power)+vec3(.13,.092,.063),mask(min(stem,handle)));
    float drawer=box(p-vec2(-.012,-.141),vec2(.171,.021),.007);
    c=mix(c,metal(drawer,grit,power*.86),mask(drawer));
    for(int i=0;i<6;i++){
        float j=float(i);
        float x=-.117+j*.041;
        float vent=box(p-vec2(x,-.136),vec2(.012,.006),.004);
        c=mix(c,vec3(.009,.007,.008)+amber*power*.12,mask(vent));
    }
    if(p.x<-.27 && p.y<-.043) {
        for(int i=0;i<7;i++){
            float j=float(i);
            vec2 a=vec2(-.636+mod(j,3.)*.065+.041*floor(j/3.),-.222+.047*floor(j/3.));
            vec2 offset=p-a;
            float stick=line(p,a,a+vec2(.087,.029))-.033;
            vec3 bark=vec3(.093,.054,.035)*(.62+.50*grit)+amber*spill*.12;
            bark+=vec3(.17,.088,.035)*exp(-abs(stick+.003)*182.);
            c=mix(c,bark,mask(stick));
            vec2 cut=vec2(offset.x*1.41,offset.y);
            float end=length(cut)-.032;
            float rings=.5+.5*cos(length(cut)*912.+.72*noise(cut*143.));
            vec3 wood=vec3(.20,.112,.060)*(.72+.28*rings)+amber*spill*.096;
            c=mix(c,wood,mask(end));
        }
    }
    float axe=line(p,vec2(-.51,-.238),vec2(-.588,.085))-.012;
    float head=box(vec2(p.x+.577,p.y-.071+.45*(p.x+.577)),vec2(.054,.017+.024*smoothstep(-.585,-.523,p.x)),.014);
    c=mix(c,mix(vec3(.19,.084,.035),metal(head,grit,power)+vec3(.095,.092,.086),mask(head)),mask(min(axe,head)));
    return c;
}
