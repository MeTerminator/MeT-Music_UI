/*
Created by shiyuelai 2025-02-26
说明：
本shader为入场shader（文件结尾为In）
效果描述： 文字水平方向收拢
本效果持续时间建议为： 1S
实际传入时间不该大于1S，应拉伸停留时间。
（1）若实际时间  cCurrentDuration >= 0.6， 则拉伸加快效果
（2）若时间时间 cCurrentDuration  < 0.6,   则跑这1S效果的最后cCurrentDuration时间
 */

#ifdef GL_ES
  precision highp float;
  precision highp sampler2D;
#endif

varying vec2 vTexCoord;

// 纹理的传输
uniform sampler2D sDiffMap2;          // 歌词的纹理图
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

// 随机数 3 in, 3 out
float hash13(vec3 p3)
{
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return floor((abs(fract((p3.x + p3.y) * p3.z)) - 0.5) * 8.0);
}

void main()
{
    vec2 posToUse = vTexCoord;
    gl_FragColor = vec4(0.0);

    // 计算时间
    float realTime = float(cCurrentTime);
    if(cCurrentDuration >= 1000)
    {
        realTime = min(realTime, 1000.0);
    }
    else if(cCurrentDuration >= 600)
    {
        realTime = 1000.0 * realTime / float(cCurrentDuration);
    }
    else
    {
        realTime += (1000.0 - float(cCurrentDuration));
    }
    realTime = Quad_easeInOut(realTime * 0.001);

    // 计算空间和旋转后点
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
    float CR = cRatio * cScaleRatio.y / cScaleRatio.x;
    vec2 offsetPos = posToUse - cLrcPos;
    float angle = (hash13(vec3(cRatio, cWordPos[0].y, float(cWordCount))) * (1.0 - realTime) + cRotateAngle) * 3.1415926 / 180.0;
    offsetPos = vec2(offsetPos.x * cos(angle) + offsetPos.y * sin(angle) / CR,
                     offsetPos.y * cos(angle) - offsetPos.x * sin(angle) * CR);
    posToUse = offsetPos + cLrcPos;

    // 开始画字
    for (int i = 0; i < cWordCount; i++)
    {
        // 计算偏离中心的位置
        float offsetX = 0.5 - (cWordPos[i].y + cWordPos[i].x) * 0.5;
        offsetX *= (2.0 - realTime) * cScaleRatio.x;
        vec2 centerW = center - vec2(offsetX, 0.0);
        vec2 offset = posToUse - centerW;
        vec2 size = vec2(cWordPos[i].y - cWordPos[i].x, 1.0) * cScaleRatio * 0.5;
        vec2 window = 0.04 * (1.0 - realTime) * vec2(1.0, cRatio) * cScaleRatio;
        if(abs(offset.x) < size.x + window.x &&  abs(offset.y) < size.y + window.y)
        {
            vec2 pos = offset / cScaleRatio;
            pos += vec2((cWordPos[i].y + cWordPos[i].x), 1.0) * 0.5;
            gl_FragColor = getSmoothColor(pos, cWordPos[i].x, cWordPos[i].y, realTime);
            gl_FragColor *= (0.3 + 0.7 * realTime);
        }
    }
}
