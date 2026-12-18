uniform sampler2D hearthRoom;
uniform bool hasHearth;
uniform vec3 hearthOrigin;
uniform vec2 hearthWobble;
uniform float hearthZoom;
void main() {
    float aspect=view.x/view.y;
    vec2 scale=vec2(max(aspect,1.),1./min(aspect,1.))/hearthZoom;
    vec2 p=hasHearth?(uv-hearthOrigin.xy)*scale:scenePoint();
    vec2 lamp=hearthWobble*scale;
    vec3 c=stoneHall(p,lamp,-.205);
    if(hasHearth) {
        float chimney=max(abs(p.x)-.317,-p.y-.155);
        float body=max(abs(p.x)-.374,max(p.y-.418,-p.y-.183));
        float chimneyMask=cover(chimney,.051)*smoothstep(.38,.47,p.y)*.36;
        float jamb=cover(body,.038);
        vec3 hearth=texture(hearthRoom,uv).rgb*4.;
        vec2 shift=vec2(.004,.003)*smoothstep(.249,.58,p.y);
        vec3 farMasonry=(texture(hearthRoom,uv+shift).rgb+
            texture(hearthRoom,uv-shift).rgb+hearth*.25)*(4./3.);
        vec3 surround=mix(hearth,farMasonry,smoothstep(.42,.55,p.y));
        float spill=smoothstep(.295,.391,abs(p.x))*smoothstep(-.19,.02,p.y);
        c=mix(c,surround*(1.-.51*spill),max(chimneyMask,jamb));
        float arch=archway(p,.232,.105);
        float roundedReturn=edge(arch-.022,58.)*smoothstep(-.18,-.087,p.y);
        c+=warm((p-lamp)*vec2(4.,3.),.41)*roundedReturn*
            vec3(.71,.34,.134)*(.56+.44*cloud(p*29.));
        float occlusion=exp(-sq(p.x/.292)-sq((p.y+.136)/.057));
        c*=1.-.56*occlusion;
        c*=1.-.33*edge(p.y+.189,67.)*cover(abs(p.x)-.36,.055);
        float floorMask=cover(p.y+.190,.020);
        float travel=max(0.,-.19-p.y);
        vec2 pool=vec2((p.x-.023-lamp.x)/(.30+.50*travel),travel/.31);
        float bounce=fall(pool*1.49);
        float mottled=.61+.39*cloud(p*vec2(61.,47.));
        c+=vec3(.38,.158,.049)*fire.y*floorMask*bounce*mottled*(1.-.52*occlusion);
        float flank=cover(abs(p.x)-.404,.091)*smoothstep(.04,.26,p.y);
        c+=vec3(.25,.099,.026)*fire.y*flank*fall((p-lamp)*vec2(3.4,4.1));

    }
    float nearEdge=uv.y+.055*uv.x-.083;
    c=mix(c,vec3(.021,.024,.029)+warm(p*2.,1.)*.052*edge(nearEdge,63.),
          cover(nearEdge,.022));
    finishScene(c);
}
