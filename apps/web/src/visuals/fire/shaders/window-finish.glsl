#version 300 es
precision highp float;
out vec4 color;
uniform sampler2D pane;
uniform vec4 rect;
uniform vec2 center, worldPerPixel, halfPane;
uniform float skew, strike, rain, time;
// DIM
void main() {
  vec2 local=(gl_FragCoord.xy-center)*worldPerPixel;
  vec2 p=vec2(local.x,local.y+skew*local.x);
  float edge=min(halfPane.x-abs(p.x),halfPane.y-abs(p.y));
  float sash=min(abs(p.x)-.004,abs(p.y-.02)-.005);
  vec2 lamp=local+vec2(-.060,.215);
  float shade=max(abs(lamp.x)-(.048-.28*lamp.y),abs(lamp.y-.024)-.045);
  float aa=1.5*max(worldPerPixel.x,worldPerPixel.y);
  float glass=smoothstep(.002,.002+aa,edge)
    *smoothstep(.001,.001+aa,sash)*smoothstep(-aa,aa,shade);
  if(glass>0.) {
    vec3 c=texture(pane,(gl_FragCoord.xy-rect.xy)/rect.zw).rgb*4.;
    c=max(c-.005,0.)*1.32;
    c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
    float reveal=1.-.33*exp(-max(edge,0.)*95.);
    float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
    color=vec4((nightLight(c*reveal)+dither/255.)*glass,glass);
  } else {
    vec2 fromWindow=local+vec2(.09,.07);
    float spill=strike*.11*exp(-length(fromWindow*vec2(3.8,4.2)));
    float lip=exp(-abs(p.y+.192)*110.)*(1.-smoothstep(.14,.16,abs(p.x)));
    float frame=exp(-abs(edge+.008)*102.)+exp(-abs(sash)*135.)*step(0.,edge);
    float behind=smoothstep(-aa,aa,shade);
    float vertical=(1.-smoothstep(.007,.013,abs(abs(p.x)-halfPane.x-.006)))
                 *(1.-smoothstep(.174,.192,abs(p.y)));
    vertical=max(vertical,(1.-smoothstep(.001,.004,abs(p.x)))*step(0.,edge));
    float path=p.x*958.+.47*sin(p.y*53.+p.x*38.)+.13*sin(p.y*171.);
    float rivulet=exp(-abs(fract(path)-.56)*12.)*vertical;
    rivulet*=smoothstep(-.70,.57,sin(p.y*23.+floor(path)*7.+time*.22));
    float bank=(1.-smoothstep(.132,.149,abs(p.x)))*behind;
    float puddleY=p.y+.192+.0011*sin(p.x*117.)+.0007*cos(p.x*233.);
    float pools=bank*smoothstep(-.48,.57,cos(p.x*49.)+.48*sin(p.x*93.)+.5*rain);
    float water=exp(-abs(puddleY)*390.)*pools;
    float glint=exp(-abs(puddleY-.0012)*990.)*pools;
    vec3 surface=mix(vec3(.43,.22,.102),vec3(.18,.29,.39),smoothstep(-.11,.07,p.x));
    float wet=rain*(.60*water+.12*rivulet*behind);
    vec3 gleam=rain*(glint*(surface+.12)*.97+rivulet*behind*vec3(.032,.052,.066));
    color=vec4(nightLight(gleam+vec3(.30,.46,.65)*spill*(1.+lip+frame*.72)),wet);
  }
}
