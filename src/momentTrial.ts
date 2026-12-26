/** Shows an example on the dial, so that a look can be judged on the module. */
let show: () => void = () => {};
export const onTryMoment = (action: () => void) => { show = action; };
export const tryMoment = () => show();
