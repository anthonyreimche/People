# Third-party notices

People ships the following third-party software in `dist/ort`, and downloads two models at first use.

## ONNX Runtime Web 1.31.1

`ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs` and
`ort-wasm-simd-threaded.wasm`, from the `onnxruntime-web` package
(https://github.com/microsoft/onnxruntime).

```
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## YuNet (downloaded, not shipped)

`face_detection_yunet_2026may.onnx`, from OpenCV Zoo
(https://github.com/opencv/opencv_zoo, commit
48b10fa505aeb51fbd127fc60a5c660040e823b7,
`models/face_detection_yunet`), a re-export of the YuNet face detector
(https://github.com/ShiqiYu/libfacedetection.train) with dynamic input sizes.
SHA-256 `ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0`.

```
MIT License

Copyright (c) 2020 Shiqi Yu <shiqi.yu@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## SFace, 8-bit (downloaded, not shipped)

`face_recognition_sface_2021dec_int8.onnx`, from OpenCV Zoo (commit
48b10fa505aeb51fbd127fc60a5c660040e823b7, `models/face_recognition_sface`):
MobileFaceNet instances trained with the SFace loss (Yaoyao Zhong et al.,
https://github.com/zhongyy/SFace, https://arxiv.org/abs/2205.12010), converted to
ONNX by Chengrui Wang. SHA-256
`2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a`. Licensed under
the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).
The face images the model was trained on carry their own terms; the model's
licence is Apache-2.0.
