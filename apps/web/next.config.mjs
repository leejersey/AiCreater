export default {
  compress: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  // Video uploads for the breakdown library go through this proxy: up to 200 MB, and slow links need more than 30 s.
  experimental: {externalDir: true, proxyClientMaxBodySize: '210mb', proxyTimeout: 600_000},
  // The live preview sandbox runs at an opaque origin (sandbox without allow-same-origin): its fonts need CORS.
  async headers(){return [{source:'/live-runtime/:path*',headers:[{key:'Access-Control-Allow-Origin',value:'*'}]}];},
  async rewrites(){return [{source:'/api/:path*',destination:`http://127.0.0.1:${process.env.AICREATER_API_PORT||8000}/api/:path*`}];},
};
