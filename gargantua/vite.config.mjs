// The development server resolves the shared CSS font URLs outside its root.
export default { server: { fs: { allow: [".", "../shared/fonts"] } } };
