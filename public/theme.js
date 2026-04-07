// Save theme to a cookie for the whole tannerplayz.com domain
function setThemeCookie(theme) {
  document.cookie = `theme=${theme}; path=/; domain=.tannerplayz.com; max-age=31536000`;
}

function getThemeCookie() {
  return document.cookie.split('; ').find(row => row.startsWith('theme='))?.split('=')[1];
}

// Apply theme on load
const savedTheme = getThemeCookie();
const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
if (savedTheme === 'dark' || (!savedTheme && systemDark)) {
  document.documentElement.setAttribute('data-theme', 'dark');
}

// Setup toggle
document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('themeToggleBtn');
  if (!toggleBtn) return;
  
  toggleBtn.addEventListener('click', () => {
    const theme = document.documentElement.getAttribute('data-theme');
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    setThemeCookie(newTheme);
  });
});
