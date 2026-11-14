// middlewares/auth.middleware.js
// وسطاء التحقق من الصلاحيات وتسجيل الدخول

function requireAuth(req, res, next) {
  if (!req.session.user) {
    req.session.errorMsg = 'يرجى تسجيل الدخول أولاً للمتابعة.';
    return res.redirect('/login');
  }
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.session.user) {
      req.session.errorMsg = 'يرجى تسجيل الدخول أولاً للمتابعة.';
      return res.redirect('/login');
    }
    if (!allowedRoles.includes(req.session.user.role)) {
      req.session.errorMsg = 'غير مصرح لك بالوصول إلى هذه الصفحة.';
      if (req.session.user.role === 'provider') return res.redirect('/provider');
      if (req.session.user.role === 'admin') return res.redirect('/admin');
      return res.redirect('/');
    }
    next();
  };
}

module.exports = {
  requireAuth,
  requireRole
};
