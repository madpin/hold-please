#define HAS_SURROUND
vec3 surround(vec2 p) {
    float power=heat*lightPulse(3.1);
    float spill=power*mix(1.78,2.52,door);
    vec3 c=cabin(p,spill);
    float grit=noise(p*245.);
    // The top recedes up and right; the flue exits through a heat-stained wall thimble.
    vec2 thimble=p-vec2(.153,.445);
    c*=1.-.72*blob(thimble,vec2(6.4,6.0));
    float plate=box(thimble,vec2(.115,.101),.012);
    vec3 shield=vec3(.068,.074,.081)*(.70+.30*grit)+amber*spill*.12;
    float socket=length(thimble*vec2(1.,1.24))-.072;
    shield*=.45+.55*smoothstep(-.005,.051,socket);
    shield+=vec3(.16,.122,.091)*exp(-abs(socket)*247.);
    float rivet=length(abs(thimble)-vec2(.095,.080))-.005;
    c=mix(c,mix(shield,vec3(.20,.164,.13),mask(rivet)),mask(plate));
    vec2 elbow=vec2(.042,.373);
    float upright=line(p,vec2(.042,.202),elbow);
    float returnPipe=line(p,elbow,vec2(.155,.447));
    float pipe=min(upright,returnPipe)-.045;
    float cylinder=clamp(min(upright,returnPipe)/.046,0.,1.);
    float joint=exp(-abs(p.y-.385+.57*(p.x-.042))*330.);
    vec3 flue=vec3(.036,.039,.043)+vec3(.14,.13,.118)*pow(1.-cylinder,1.7)
            +amber*spill*(.07+.14*cylinder)*exp(-abs(p.y-.228)*4.);
    flue+=vec3(.10,.087,.072)*(joint+exp(-abs(p.y-.300)*420.));
    c=mix(c,flue*(.86+.22*grit),mask(pipe));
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
    iron+=amber*.29*spill*blob(p-vec2(-.015,-.094),vec2(4.,11.));
    float glassBounce=blob(p-vec2(.115,.015),vec2(4.0,6.0));
    iron+=amber*spill*(.012+.20*glassBounce)*(.76+.24*grit);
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
    float projected=(p.x-hinge.x)/(abs(width)<.002?(width<0.?-.002:.002):width);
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
        float reflected=blob(leaf-vec2(-.091,-.033),vec2(5.1,10.8));
        float folds=noise(vec2(leaf.x*16.,leaf.y*24.-phase*1.25));
        pane+=door*power*vec3(1.23,.33,.074)*reflected*(.22+.78*folds)*(1.-.51*soot);
        vec3 casting=metal(frame,grit,power*.66)+amber*spill*.070;
        casting+=vec3(.23,.129,.054)*power*exp(-abs(glass-.006)*225.);
        c=mix(c,mix(casting,pane,mask(glass)),mask(frame));
    }
    for(int i=0;i<2;i++){
        vec2 joint=p-hinge-vec2(0.,i==0?-.092:.087);
        float pin=box(joint,vec2(.017,.036),.005);
        vec3 knuckle=vec3(.065,.064,.061)+vec3(.235,.15,.082)*exp(-abs(joint.x+.004)*141.);
        knuckle*=.70+.30*smoothstep(.001,.005,abs(joint.y+.006));
        float spindle=box(joint,vec2(.008,.044),.003);
        c=mix(c,vec3(.29,.215,.149),mask(spindle));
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
    vec2 stump=p-vec2(-.531,-.255);
    float base=box(stump,vec2(.082,.045),.013);
    float end=length(stump*vec2(1.,3.8)-vec2(0.,.151))-.084;
    vec3 cambium=vec3(.113,.066,.042)+spill*vec3(.26,.12,.038)*(.46+.54*grit);
    c=mix(c,cambium*(.48+.52*noise(stump*vec2(149.,26.))),mask(base));
    c=mix(c,cambium*1.44,mask(end));
    vec2 axeHead=p-vec2(-.534,-.194);
    float blade=box(vec2(axeHead.x,axeHead.y-.33*axeHead.x),
                    vec2(.054,.015+.019*smoothstep(-.02,.049,axeHead.x)),.006);
    float haft=line(p,vec2(-.548,-.188),vec2(-.647,.051))-.010;
    c=mix(c,vec3(.20,.104,.047)+amber*spill*.075,mask(haft));
    c=mix(c,metal(blade,grit,power)+vec3(.16,.145,.125)*smoothstep(-.051,.051,axeHead.x),mask(blade));
    return c;
}
