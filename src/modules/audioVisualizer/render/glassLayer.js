export function supportsFrostedGlass() {
  return typeof CSS !== 'undefined' && CSS.supports &&
    (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
}

export function createGlassLayer(el) {
  let lastPath = '';
  let lastOpacity = -1;
  let visible = false;

  function setLayout(left, top, width, height) {
    if (!el) return;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
  }

  function setClipPath(pathString) {
    if (!el || !pathString || pathString === lastPath) return;
    lastPath = pathString;
    const value = `path("${pathString}")`;
    el.style.clipPath = value;
    el.style.webkitClipPath = value;
  }

  function setOpacity(alpha) {
    if (!el) return;
    if (lastOpacity < 0 || Math.abs(alpha - lastOpacity) >= 0.01 || (alpha === 1 && lastOpacity !== 1)) {
      lastOpacity = alpha;
      el.style.opacity = alpha.toFixed(3);
    }
  }

  function show() {
    if (!el || visible) return;
    el.style.display = 'block';
    visible = true;
  }

  function hide() {
    if (!el || !visible) return;
    el.style.display = 'none';
    visible = false;
  }

  function hasPath() {
    return !!lastPath;
  }

  return { setLayout, setClipPath, setOpacity, show, hide, hasPath };
}
