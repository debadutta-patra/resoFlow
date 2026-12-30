window.MathJax = {
  tex: {
    inlineMath: [["\\(", "\\)"]],
    displayMath: [["\\[", "\\]"]],
    processEscapes: true,
    processEnvironments: true
  },
  chtml: {
    // Write the styles of all characters at once. Styles that are added as they
    // are needed get lost when the theme changes the page without a reload, and
    // the equations are then invisible.
    adaptiveCSS: false
  },
  startup: {
    // Done below, once for each page
    typeset: false
  },
  options: {
    // Its accessibility entries load files that are not kept here. Screen readers
    // get the equations as MathML without it.
    enableMenu: false,
    ignoreHtmlClass: ".*|",
    processHtmlClass: "arithmatex"
  }
};

document$.subscribe(() => {
  MathJax.startup.promise = MathJax.startup.promise.then(() => {
    MathJax.typesetClear()
    MathJax.texReset()
    return MathJax.typesetPromise()
  })
})
