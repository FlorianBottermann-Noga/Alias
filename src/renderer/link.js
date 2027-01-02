'use strict';

// Called by the main process (executeJavaScript); returns the size needed.
window.showLink = (text, max) => {
  const node = document.getElementById('link');
  node.textContent = text;
  node.style.maxWidth = `${max}px`;
  const box = node.getBoundingClientRect();
  return { width: Math.ceil(box.width), height: Math.ceil(box.height) };
};
