public class m{

    static boolean isPalindromeRec(String s,int left,int right) {
        if(left >= right) {
            return true;
        }

        if(s.charAt(left) != s.charAt(right)) {
            return false;
        }

        return isPalindromeRec(s,left+1,right-1);
    }


    static int factorial(int n) {
        if(n == 0 || n==1) {
            return 1;
        }

        return n *factorial(n-1);
    }

    static int fibonacci(int n) {
        if(n == 0) {
            return 0;
        }

        if(n ==1) {
            return 1;
        }

        return fibonacci(n-1) + fibonacci(n-2);
    }
    static boolean isPalindrome(String s) {
        return isPalindromeRec(s,0,str.length()-1);
    }

    static String reverse(String str,int len) {
        if(len < 1) {
            return "";
        }

        if(len == 1) {
            return String.valueOf(str.charAt(0));
        }

        return str.charAt(len-1)+reverse(str,len-1);
    }

    static int towerOfHanoi(int n,int from ,int to,int aux) {
        int moves=0;
        if(n >= 1) {
            moves += towerOfHanoi(n-1,from ,aux,to);

            moves++;

            moves+= towerOfHanoi(n-1,aux,to,from);
        }

        return moves;
    }
    public static void main(String args[]) {

    }
}