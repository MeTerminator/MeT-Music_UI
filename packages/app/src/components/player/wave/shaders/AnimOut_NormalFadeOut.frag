/*
Created by shiyuelai 2025-02-27
说明：
本shader为渐隐出场shader（文件结尾为Out）
效果描述：文字渐隐消失
本效果持续时间建议为： 1S
实际则按比例完整的快速渐隐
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
uniform highp int cCurrentTime;       // 该阶段已运行时间，单位：ms
uniform highp int cCurrentDuration;   // 该阶段总时间

// 运动缓动曲线
float Quad_easeInOut(float speed)
{
    if(speed <= 0.5)
    {
        return 2.0 * speed * speed;
    }
    else
    {
        return 1.0 - 2.0 * (1.0 - speed) * (1.0 - speed);
    }
}

vec4 getSmoothColor(vec2 position, float xpos, float ypos, float degree)
{
    vec4 color = vec4(0.0);
    vec2 step = 0.003 * (1.0 - degree) * vec2(1.0, cRatio);
    float sum_w = 0.0;
    float gaus_coff[6];
    gaus_coff[0] = 1.0;
    gaus_coff[1] = 0.969233;
    gaus_coff[2] = 0.882497;
    gaus_coff[3] = 0.754839;
    gaus_coff[4] = 0.60653;
    gaus_coff[5] = 0.457833;
    for(float i = -5.0; i <= 5.0; i += 1.0)
    {
        for(float j = -5.0; j <= 5.0; j += 1.0)
        {
            vec2 pos = position + step * vec2(i,j);
            if(pos.x > xpos && pos.x < ypos && pos.y < 1.0 && pos.y > 0.0)
            {
                vec4 temp = texture2D(sDiffMap2, pos);
                float gama1 = gaus_coff[int(abs(i))];
                float gama2 = gaus_coff[int(abs(j))];
                float gaus_ker = gama1 * gama2;
                sum_w += gaus_ker;
                color += temp * gaus_ker;
            }
        }
    }
    color = color / sum_w;
    return color;
}

void main()
{
    vec2 posToUse = vTexCoord;
    gl_FragColor = vec4(0.0);

    // 计算时间
    float realTime = float(cCurrentTime);
    float maxMotionTime = 500.0;
    if(float(cCurrentDuration) >= maxMotionTime)
    {
        float idleTime = float(cCurrentDuration) - maxMotionTime;
        realTime = max(0.0, realTime - idleTime) / maxMotionTime;
    }
    else
    {
        realTime /= float(cCurrentDuration);
    }
    realTime = 1.0 - Quad_easeInOut(realTime);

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
    vec2 window = 0.04 * (1.0 - realTime) * vec2(1.0, cRatio) * cScaleRatio;
    if(abs(offset.x) < size.x + window.x &&  abs(offset.y) < size.y + window.y)
    {
        vec2 pos = offset / (2.0 * size) + 0.5;
        gl_FragColor = getSmoothColor(pos, 0.0, 1.0, realTime);
        gl_FragColor *= realTime;
    }
}
