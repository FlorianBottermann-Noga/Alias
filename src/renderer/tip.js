'use strict';

// Called by the main process (executeJavaScript); returns the size needed.
window.showTip = (value, note) => {
  document.getElementById('value').textContent = value;
  document.getElementById('note').textContent = note;
  const box = document.getElementById('tip').getBoundingClientRect();
  return { width: Math.ceil(box.width), height: Math.ceil(box.height) };
};
