/**
 * Next 16.4 sends a redirect's address twice the first time a page is made, and Chrome reads the two as one
 * broken address. This header can only have one value, so adding it again replaces it.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ServerResponse } = await import("node:http");
    const append = ServerResponse.prototype.appendHeader;
    ServerResponse.prototype.appendHeader = function (name, value) {
      return name.toLowerCase() === "location" ? this.setHeader(name, value) : append.call(this, name, value);
    };
  }
}
