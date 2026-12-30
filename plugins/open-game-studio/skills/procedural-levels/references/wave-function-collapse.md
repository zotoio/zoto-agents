# WaveFunctionCollapse

Use when: the layout or texture should imitate an example picture you drew.

[mxgmn/WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse) learns a layout or texture from a small sample. For levels made of tiles you define, use the bundled solver instead.

- The code is MIT, but **many of its sample pictures come from commercial games. Draw your own samples.**
- It needs the .NET 10 SDK and runs from the command line. Generate during development and ship the result, not the tool.
- **It reads `samples.xml` and `samples/` from the current folder, and first deletes the files in `output/` there.** Run it in an empty folder of its own.
- With a fixed `seed`, its ten retries repeat the same failure. Raise `screenshots` to try more seeds.
- Its image library has known advisories (ImageSharp 3.1.12), so give it only pictures you made.
- It does not check that a level can be finished. Do that yourself before using its output.
