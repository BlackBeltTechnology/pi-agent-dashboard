// Stands for a CommonJS npm package that requires the host's React.
const React = require("react");
const { jsx } = require("react/jsx-runtime");

exports.CjsBadge = function CjsBadge() {
  const [label] = React.useState("from cjs");
  return jsx("b", { children: label });
};
