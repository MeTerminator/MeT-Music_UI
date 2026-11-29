/*
Created by shiyuelai 2025-02-27
说明：
本shader为停留shader（文件结尾为Loop）
效果描述：最简单的停留，无效果静止
本效果持续时间建议为： 无，任何时间均可
 */

#ifdef GL_ES
  precision highp float;
  precision highp sampler2D;
#endif

varying vec2 vTexCoord;

// 纹理的传输
uniform sampler2D sDiffMap2;        // 歌词的纹理图
uniform int cWordCount;               // 该行歌词包含的字数

// 空间信息
uniform float cRatio;                 // 歌词纹理长宽比
uniform vec2 cScaleRatio;             // 歌词纹理与画布纹理的比例
uniform vec2 cWordPos[20];            // 纹理图中每个字的位置信息，x分量为起始位置，Y分量为终止位置。
uniform vec2 cLrcPos;                 // 歌词位置
uniform int cAlignmentType;           // 对齐方式, 0:做对齐 1:中心对齐  2:右对齐
uniform float cRotateAngle;           // 旋转角度, 0-360度

// 时间信息
uniform highp int cCurrentTime;      // 该阶段已运行时间，单位：ms
uniform highp int cCurrentDuration;  // 该阶段总时间

void main()
{
    vec2 posToUse = vTexCoord;
    gl_FragColor = vec4(0.0);
    // 计算空间
    vec2 center = cLrcPos;
    if(cAlignmentType == 0)
    {
        center.x += cScaleRatio.x * 0.5;
    }
    else if(cAlignmentType == 2)
    {
        center.x -= cScaleRatio.x * 0.5;
    }

    // 考虑旋转
    float CR = cRatio * cScaleRatio.x / cScaleRatio.y;
    vec2 offsetPos = posToUse - cLrcPos;
    float angle = cRotateAngle * 3.1415926 / 180.0;
    offsetPos = vec2(offsetPos.x * cos(angle) + offsetPos.y * sin(angle) / CR,
                     offsetPos.y * cos(angle) - offsetPos.x * sin(angle) * CR);
    posToUse = offsetPos + cLrcPos;

    vec2 offset = posToUse - center;
    vec2 size = cScaleRatio * 0.5;
    if(abs(offset.x) < size.x  &&  abs(offset.y) < size.y)
    {
        vec2 pos = offset / (2.0 * size) + 0.5;
        gl_FragColor = texture2D(sDiffMap2, pos);
    }
}
