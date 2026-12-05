/* eslint-disable @next/next/no-img-element */

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'original' | 'primary';
}

export function Logo({ size = 'md', tone = 'original' }: LogoProps) {
  const heights = {
    sm: 70,
    md: 95,
    lg: 115,
    xl: 155,
  };

  return (
    <img
      src={tone === 'primary' ? '/logo-compasss-primary.png' : '/logo-compasss.png'}
      alt="CompaSSS"
      style={{
        height: `${heights[size]}px`,
        width: 'auto',
        maxWidth: tone === 'primary' ? '245px' : '100%',
        objectFit: 'contain',
        flexShrink: 0,
        transition: 'opacity 0.3s ease',
      }}
    />
  );
}
