// What the E90 fault codes met so far most likely mean, per module (the same number can mean something else in
// another module). Matched by module type against a community copy of BMW's fault lists
// (github.com/josemalm32/cic-bmw-diagnostics): FRM_70, KOMB87, DSC_87, MSV80, GS1912, MRS5. The exact module
// versions in the car were not matched, so every name is "likely", not confirmed.
// group 'comms' = a module lost contact with another one, or lost power, for a while.
const CODES={
  '72':{ '9CBB':{name:'short circuit on a light or its wiring (BMW bulletin SIB 61 10 26)',check:'Find the short before any coding'},
    'A8A8':{name:'high beam, left',check:'Bulb-out check; LED bulbs can trip it while the light works'},
    'A8A9':{name:'high beam, right',check:'Bulb-out check; LED bulbs can trip it while the light works'},
    'A8AA':{name:'low beam, left',check:'Bulb-out check; LED bulbs can trip it while the light works'},
    'A8AB':{name:'low beam, right',check:'Bulb-out check; LED bulbs can trip it while the light works'},
    'A8AE':{name:'fog light, left',check:'See if the fog light works'},
    'A8AF':{name:'fog light, right',check:'See if the fog light works'},
    'A8B1':{name:'turn signal, front right',check:'See if it blinks'},
    'A8B6':{name:'brake light, left',check:'Have someone press the pedal and look'},
    'A8C4':{name:'brake light, right (second one on US cars)',check:'Have someone press the pedal and look'} },
  '60':{ 'A554':{name:'no sign of life from the phone module',group:'comms'},
    'A559':{name:'switched power (terminal 30g_f) was cut off',group:'comms',check:'Battery voltage'},
    '931A':{name:'fuel level sensor, right',check:'Does the gauge read right?'},
    'A3AE':{name:'engine speed message missing',group:'comms'},'A3B2':{name:'ignition status message missing',group:'comms'},
    'A550':{name:'vehicle speed message missing',group:'comms'},'A3BD':{name:'no sign of life from the central gateway',group:'comms'},
    'A3B6':{name:'car access answer missing',group:'comms'},'E107':{name:'CAN bus off',group:'comms'},'E104':{name:'CAN low wire error',group:'comms'} },
  '29':{ 'D35A':{name:'ignition status message missing',group:'comms'},'D358':{name:'outside temperature and time message from the cluster missing',group:'comms'},
    'D359':{name:'mileage message from the cluster missing',group:'comms'},'5DEC':{name:'note: engine power reduction was active'} },
  '12':{ '2EF4':{name:'thermostat, mechanical',check:'Replace the thermostat'},'2A16':{name:'fuel tank ventilation'},'2AAC':{name:'DISA valve (intake)'} },
  '18':{ '578E':{name:'transmission fluid worn',check:'Plan a fluid service; probably a calculated wear counter'} },
  '01':{ 'C944':{name:'bus wiring error',group:'comms'},'C947':{name:'bus communication error',group:'comms'},
    '93D2':{name:'"passenger airbag off" light',check:'Is the airbag light on?'},'93C3':{name:'passenger seat mat (senses if someone sits there)',check:'Is the airbag light on?'} } };
const lookup=(addrHex,code)=>(CODES[addrHex]||{})[code]||null;
module.exports={CODES,lookup};
