/**
 * loupe.js — Lupa forense: al pasar el mouse sobre la imagen, muestra una ampliación
 * circular de la zona (útil para revisar manos, texto, texturas y bordes).
 * Solo en dispositivos con mouse; en pantallas táctiles no se activa.
 */
const ZOOM = 2.6;

/**
 * @param {HTMLElement} stage  contenedor posicionado de la imagen
 * @param {HTMLImageElement} img  imagen con object-fit: contain que ocupa todo el contenedor
 */
export function attachLoupe(stage, img) {
  if (!stage || !img || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const lens = document.createElement('div');
  lens.className = 'loupe';
  lens.setAttribute('aria-hidden', 'true');
  const hint = document.createElement('span');
  hint.className = 'loupe-hint';
  hint.textContent = '🔍 Lupa: pasá el mouse';
  stage.append(lens, hint);

  const hide = () => lens.classList.remove('on');

  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !img.naturalWidth || stage.classList.contains('is-loading')) return hide();
    const box = img.getBoundingClientRect();
    // Área donde realmente se dibuja la imagen (object-fit: contain deja márgenes)
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const left = box.left + (box.width - w) / 2;
    const top = box.top + (box.height - h) / 2;
    const x = e.clientX - left;
    const y = e.clientY - top;
    if (x < 0 || y < 0 || x > w || y > h) return hide();
    const s = stage.getBoundingClientRect();
    const r = lens.offsetWidth / 2;
    lens.style.left = `${e.clientX - s.left}px`;
    lens.style.top = `${e.clientY - s.top}px`;
    lens.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
    lens.style.backgroundSize = `${w * ZOOM}px ${h * ZOOM}px`;
    lens.style.backgroundPosition = `${r - x * ZOOM}px ${r - y * ZOOM}px`;
    lens.classList.add('on');
    hint.hidden = true;
  });
  stage.addEventListener('pointerleave', hide);
  img.addEventListener('load', hide);
}
