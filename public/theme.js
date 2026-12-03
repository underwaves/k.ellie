try {
  var t = localStorage.getItem('ellie-theme');
  document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light';
} catch (e) {}
