// Shared player-list/customer portrait; only validated hex colours enter SVG.
export function createFrogIcon(color, isWhite = false, width = 16, height = 11) {
    const baseColor=isWhite?'#ffffff':(/^#[0-9a-f]{6}$/i.test(color||'')?color:'#4CAF50');
    const darkColor=isWhite?'#cccccc':shadeColor(baseColor,-30);
    return `<svg aria-hidden="true" viewBox="0 0 108.9 74.65" style="width: ${width}px; height: ${height}px;">
        <rect fill="${baseColor}" x="13.68" y="20.71" width="81.55" height="48"/>
        <rect fill="${darkColor}" y="40.84" width="24.77" height="33.81"/>
        <rect fill="#fff" x="26.71" width="24.77" height="33.81"/>
        <rect fill="#fff" x="59.35" width="24.77" height="33.81"/>
        <rect fill="${darkColor}" x="84.13" y="40.84" width="24.77" height="33.81"/>
        <rect fill="#000" x="35.29" y="13.1" width="7.61" height="7.61"/>
        <rect fill="#000" x="67.94" y="13.1" width="7.61" height="7.61"/>
    </svg>`;
}
function shadeColor(color,percent) {
    const num=parseInt(color.slice(1),16),amt=Math.round(2.55*percent);
    const channel=shift=>Math.max(0,Math.min(255,((num>>shift)&255)+amt));
    return '#'+(0x1000000+channel(16)*0x10000+channel(8)*0x100+channel(0)).toString(16).slice(1);
}
