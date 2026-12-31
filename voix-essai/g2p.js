/* Prononciation : copie de vxG2P (index.html de Le Saint Teh) */
const VXP={
  a:{F:[730,1150,2500,3500]},e:{F:[480,1450,2450,3400]},E:{F:[560,1800,2550,3500]},é:{F:[400,2150,2700,3500]},
  i:{F:[290,2300,3000,3700]},o:{F:[420,820,2450,3400]},u:{F:[310,760,2300,3300]},y:{F:[290,1850,2300,3300]},ø:{F:[400,1550,2400,3400]},
  A:{F:[660,1000,2500,3400],nas:1},O:{F:[460,780,2400,3300],nas:1},I:{F:[600,1500,2500,3400],nas:1},
  m:{F:[280,1100,2400,3300],k:'n'},n:{F:[280,1500,2550,3400],k:'n'},ɲ:{F:[280,1900,2600,3400],k:'n'},
  l:{F:[360,1300,2700,3500],k:'l'},r:{F:[500,1300,2400,3400],k:'r'},w:{F:[300,750,2300,3300],k:'l'},j:{F:[280,2250,2950,3600],k:'l'},
  s:{k:'f',nf:6500,nq:1.6},z:{k:'f',nf:6200,nq:1.6,v:1},S:{k:'f',nf:3000,nq:1.5},Z:{k:'f',nf:2900,nq:1.5,v:1},f:{k:'f',nf:2200,nq:.6},v:{k:'f',nf:2000,nq:.6,v:1},
  p:{k:'p',nf:900},b:{k:'p',nf:800,v:1},t:{k:'p',nf:4200},d:{k:'p',nf:3800,v:1},k:{k:'p',nf:2000},g:{k:'p',nf:1900,v:1}};
function vxVowel(p){var x=VXP[p];return !!(x&&x.F&&!x.k)}
function vxG2P(w0){
  var w=w0.toLowerCase().replace(/[’']/g,'').replace(/[^a-zàâäçéèêëîïôöùûüÿœæ]/g,'');if(!w)return [];
  w=w.replace(/cœu/g,'keu').replace(/œu/g,'eu').replace(/œ/g,'eu').replace(/æ/g,'é');
  var EX={ville:'vil',mille:'mil',tranquille:'trankil',les:'lE',des:'dE',mes:'mE',tes:'tE',ses:'sE',ces:'sE',est:'E',et:'é',oui:'wi',femme:'fam',monsieur:'møsjø',second:'søgO',yeux:'jø',eux:'ø',fils:'fis'};
  if(EX[w])return EX[w].split('').map(function(c){return c==='ø'?'ø':c});
  var V='aeiouyàâäéèêëîïôöùûüÿ',out=[],i=0,L=w.length;
  function at(k){return w.charAt(k)}function isV(c){return !!c&&V.indexOf(c)>=0}
  function nasal(k){var c=at(k),d=at(k+1);return (c==='n'||c==='m')&&!isV(d)&&d!=='n'&&d!=='m'&&!(c==='m'&&d==='m')}
  /* consonnes finales muettes */
  var end=L;if(L>2&&'stdxzp'.indexOf(at(L-1))>=0&&!(at(L-1)==='s'&&L<=2)){end=L-1;if(at(end-1)==='s'||at(end-1)==='t'&&at(L-1)==='s')end--}
  if(end>2&&at(end-1)==='e'&&(!isV(at(end-2))||'éiuy'.indexOf(at(end-2))>=0))end--; /* e muet final (aussi après qu / gu) */
  if(L>3&&w.slice(-3)==='ent'&&!isV(at(L-4))&&isV(at(L-5)))end=L-3; /* ils chantent */
  while(i<end){var c=at(i),n2=w.substr(i,2),n3=w.substr(i,3),n4=w.substr(i,4);
    if(n4==='tion'&&i>0){out.push(at(i-1)==='s'?'t':'s','j','O');i+=4;continue}
    if(n3==='eau'){out.push('o');i+=3;continue}
    if(n3==='ain'||n3==='ein'){if(nasal(i+2)){out.push('I');i+=3;continue}out.push('E');i+=2;continue}
    if(n3==='oin'&&nasal(i+2)){out.push('w','I');i+=3;continue}
    if(n3==='ill'&&i>0&&isV(at(i-1))){out.push('j');i+=3;continue}
    if(n3==='ill'){out.push('i','j');i+=3;continue}
    if(n3==='qu'+at(i+2)&&false){}
    if(n2==='au'){out.push('o');i+=2;continue}
    if(n2==='ou'||n2==='où'||n2==='oû'){out.push('u');i+=2;continue}
    if(n2==='oi'||n2==='oî'){out.push('w','a');i+=2;continue}
    if(n2==='ai'||n2==='ei'||n2==='aî'){out.push('E');i+=2;continue}
    if(n3==='oeu'){out.push('ø');i+=3;continue}
    if(n2==='eu'||n2==='oe'){out.push('ø');i+=2;continue}
    if((c==='a'||c==='e')&&nasal(i+1)){out.push('A');i+=2;continue}
    if(c==='o'&&nasal(i+1)){out.push('O');i+=2;continue}
    if((c==='i'||c==='y'||c==='u')&&nasal(i+1)){out.push('I');i+=2;continue}
    if(n2==='er'&&i+2>=end&&end===L){out.push('é');i+=2;continue}
    if(n2==='ez'&&i+2>=L){out.push('é');i+=2;continue}
    if(n2==='et'&&i+2>=L){out.push('E');i+=2;continue}
    if(n2==='ch'){out.push('S');i+=2;continue}
    if(n2==='ph'){out.push('f');i+=2;continue}
    if(n2==='gn'){out.push('ɲ');i+=2;continue}
    if(n2==='qu'){out.push('k');i+=2;continue}
    if(n2==='th'){out.push('t');i+=2;continue}
    if(n2==='gu'&&'eiéèêy'.indexOf(at(i+2))>=0){out.push('g');i+=2;continue}
    if(c==='c'){out.push('eiéèêy'.indexOf(at(i+1))>=0?'s':'k');i+=at(i+1)==='c'?2:1;continue}
    if(c==='ç'){out.push('s');i++;continue}
    if(c==='g'){out.push('eiéèêy'.indexOf(at(i+1))>=0?'Z':'g');i+=at(i+1)==='g'?2:1;continue}
    if(c==='j'){out.push('Z');i++;continue}
    if(c==='x'){out.push('k','s');i++;continue}
    if(c==='h'){i++;continue}
    if(c==='s'){if(at(i+1)==='s'){out.push('s');i+=2;continue}out.push(i>0&&isV(at(i-1))&&isV(at(i+1))?'z':'s');i++;continue}
    if(c==='y'){out.push(isV(at(i+1))?'j':'i');i++;continue}
    if('aàâä'.indexOf(c)>=0){out.push('a');i++;continue}
    if(c==='é'){out.push('é');i++;continue}
    if('èêë'.indexOf(c)>=0){out.push('E');i++;continue}
    if(c==='e'){/* e devant deux consonnes ou consonne finale prononcée : è */var a=at(i+1),b2=at(i+2);out.push(a&&!isV(a)&&(b2&&!isV(b2)&&b2!=='r'&&b2!=='l'||i+2>=end&&'rlcf'.indexOf(a)>=0)?'E':'e');i++;continue}
    if('iîï'.indexOf(c)>=0){out.push(isV(at(i+1))&&i+1<end&&i>0?'j':'i');i++;continue}
    if('oôö'.indexOf(c)>=0){out.push('o');i++;continue}
    if('uùûü'.indexOf(c)>=0){out.push(isV(at(i+1))&&i+1<end&&at(i+1)!=='e'?'w':'y');i++;continue}
    if(VXP[c]){if(out[out.length-1]!==c)out.push(c);i+=at(i+1)===c?2:1;continue}
    i++}
  if(!out.some(vxVowel))out.push('e');return out}
export { vxG2P };
