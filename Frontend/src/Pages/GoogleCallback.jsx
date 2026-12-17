import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

const GoogleCallback = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    useEffect(() => {
        const status = searchParams.get('status');
        const type = searchParams.get('type');

        if (status === 'success') {
            // Token is set in cookie by backend, we just handle navigation
            if (type === 'user') {
                navigate('/home');
            } else if (type === 'captain') {
                navigate('/captain-home');
            } else {
                navigate('/login');
            }
        } else {
            navigate('/login');
        }
    }, [searchParams, navigate]);

    return (
        <div className="flex justify-center items-center h-screen">
            Processing Login...
        </div>
    );
};

export default GoogleCallback;
