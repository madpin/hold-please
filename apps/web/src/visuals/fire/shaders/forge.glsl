vec3 coalBed(vec2 q,float pulse) {
    vec2 grid=q*vec2(119.,165.);
    vec2 base=floor(grid);
    float first=10.,second=10.,id=0.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) {
        vec2 cell=base+vec2(x,y);
        vec2 point=cell+vec2(hash(cell),hash(cell+181.))*.83+.085;
        float d=length((point-grid)*vec2(1.,.86));
        if(d<first) {
            second=first;
            first=d;
            id=hash(cell-27.);
        } else second=min(second,d);
    }
    float crust=smoothstep(.017,.18,second-first);
    float heat=fall((q-vec2(-.022,.025))*vec2(7.5,26.))*(.63+.9*pulse);
    float lit=heat*(.3+.7*id)*(.30+.92*fire.x);
    vec3 cracks=temperature(clamp(lit,0.,1.))*lit*1.24;
    vec3 clinker=mix(vec3(.037,.024,.019),vec3(.23,.18,.146),id*grit(q));
    clinker+=temperature(lit*.71)*pow(lit,2.)*.38;
    return mix(cracks,clinker,crust*.91);
}
void main() {
    vec2 p=scenePoint();
    float pulse=motion.z;
    vec3 c=stoneHall(p,vec2(.008,.015),-.225);
    vec3 key=warm(p*vec2(3.0,3.8),.31)*(1.02+.8*pulse);
    float base=box(p-vec2(-.016,-.126),vec2(.275,.148));
    float baseSide=max(abs(p.x-.245)-.050,max(p.y-.009,-p.y-.289));
    c*=1.-.76*exp(-sq((p.x-.035)/.31)-sq((p.y+.276)/.049));
    c=mix(c,masonry(p,vec2(.115,.046),key*.82),cover(base,.003));
    c=mix(c,masonry(p+vec2(.05,.024),vec2(.116,.046),key*.32),cover(baseSide,.003));
    vec2 hearth=p-vec2(-.007,.014);
    float bed=oval(hearth,vec2(.255,.071));
    float front=oval(hearth+vec2(.0,.018),vec2(.268,.071));
    c=mix(c,metal(p,front,length(key)*1.5),cover(front,.003));
    if(bed<.006) c=mix(c,coalBed(hearth,pulse),cover(bed,.0025));
    float frontLip=cover(abs(front)-.004,.003)*cover(hearth.y+.029,.004);
    c+=key*vec3(.58,.26,.085)*frontLip;

    float opening=max(abs(p.x+.022)-.25,max(p.y-.274,.033-p.y));
    if(opening<.025 && p.y>.031) {
        float back=cover(opening,.011);
        vec3 soot=masonry(p,vec2(.092,.044),key*.24);
        soot*=.46+.47*exp(-p.y*9.);
        c=mix(c,soot,back*.92);
        c+=key*vec3(.27,.151,.044)*exp(-sq(p.x*7.)-p.y*10.)*back;
    }
    float t=motion.x;
    vec2 plume=vec2((p.x+.023-.07*p.y)/.108,(p.y-.026)/(.095+.054*pulse+.028*fire.z));
    float vent=cover(abs(p.x+.02)-.229,.01);
    c+=turbulentFlame(plume,t,fuel.y)*vent*(.44+.63*pulse)*fire.x;
    c+=sparks(p-vec2(-.020,.044),.39,.53,.50+.49*pulse)*vent*fire.x;
    float hood=max(abs(p.x+.028)-(.271-.72*(p.y-.218)),max(.21+.025*p.x-p.y,p.y-.449));
    float pipe=box(p-vec2(-.030,.60),vec2(.10,.172));
    float iron=min(hood,pipe);
    float seam=edge(p.y-.227-.025*p.x,170.)+edge(abs(p.x+.028)-(.224-.71*(p.y-.218)),176.)*.67;
    float glare=exp(-sq((p.x+.071)/.167)-abs(p.y-.227)*11.);
    vec3 steel=metal(p,iron,length(key)*.84)+
        vec3(.51,.21,.062)*fire.y*glare*(.22+.91*seam)*(1.+pulse*.9);
    float rivet=oval(vec2((fract((p.x+.016)*21.)-.5)/21.,p.y-.232-.025*p.x),vec2(.0038));
    steel+=key*.44*edge(rivet,349.)*cover(abs(p.x)-.24,.006);
    c=mix(c,steel,cover(iron,.003));

    vec2 tools=p-vec2(.416,.223);
    float rail=box(tools,vec2(.123,.009));
    float tongs=min(segment(tools,vec2(-.06,.002),vec2(-.072,-.186)),
                    segment(tools,vec2(-.062,-.017),vec2(-.035,-.169)))-.004;
    float hammer=min(box(tools-vec2(.034,-.025),vec2(.030,.017)),
                     segment(tools,vec2(.038,-.007),vec2(.03,-.155))-.006);
    float poker=segment(tools,vec2(.088,.01),vec2(.106,-.218))-.004;
    float hanging=min(rail,min(poker,min(tongs,hammer)));
    c*=1.-.63*cover(hanging-.008,.007);
    c=mix(c,metal(tools,hanging,length(key)*.76),cover(hanging,.002));

    vec2 a=p-vec2(mix(.318,.505,smoothstep(.6,1.3,view.x)), -.232);
    a.y-=.036*a.x;
    float anvilFace=box(a-vec2(.024,.068),vec2(.137,.024));
    float horn=max(abs(a.y-.067)-max(.0,.025+.235*(a.x+.084)),
                   max(-a.x-.213,a.x+.062));
    float waist=max(abs(a.x-.028)-(.051+.52*abs(a.y-.004)),abs(a.y-.005)-.058);
    float heel=box(a-vec2(.022,-.062),vec2(.114,.022));
    float anvil=min(min(anvilFace,horn),min(waist,heel));
    float stump=box(a+vec2(.018,.19),vec2(.134,.116));
    c=mix(c,timber(a.yx)*(.16+.51*length(key)),cover(stump,.008));
    float shadow=edge(a.y+.084,130.)*cover(abs(a.x)-.135,.018);
    c*=1.-.61*shadow;
    vec3 anvilSteel=metal(a,anvil,length(key)*.97)+vec3(.42,.202,.085)*fire.y*
        edge(a.y-.091,142.)*cover(abs(a.x+.017)-.16,.04)*(.65+.44*pulse);
    c=mix(c,anvilSteel,cover(anvil,.0045));
    finishScene(c);
}
